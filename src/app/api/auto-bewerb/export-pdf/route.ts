import { NextResponse } from "next/server";
import {
  buildLetterFolio,
  BEW_LETTER_PDF_MIME,
  generateLetterPdf,
  letterPdfFilename,
} from "@/lib/bew-letter-pdf";
import { emailBodyToHtml } from "@/lib/studio";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { autoBewerbLetterSchema } from "@/lib/auto-bewerb/schema";
import { CvPdfOverflowError, cvPdfFilename, generateCvPdf } from "@/lib/auto-bewerb/cv-pdf";
import {
  buildCoverLetterSubject,
  detectLetterApplicationMode,
  polishGermanCoverLetter,
  resolveCompanyHeaderInfo,
} from "@/lib/auto-bewerb/letter-fallback";
import {
  getAutoBewerbCompany,
  getAutoBewerbSignatureImage,
  getLatestAutoBewerbCv,
  getLatestAutoBewerbDocument,
  resolveAutoBewerbPhotoDataUrl,
} from "@/lib/auto-bewerb/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * AUTO BEWERB — PDF export of a company's REVIEWED documents (preview /
 * download). Renders deterministically with the existing pdf-lib pipeline
 * (same renderer the send path uses), reads only the stored, user-reviewed
 * version — nothing is re-generated or invented. No storage write: the PDF
 * is produced on demand and streamed to the owner.
 *
 *  - GET ?companyId=…&doc=cv     → the tailored Lebenslauf (A4, Helvetica)
 *  - GET ?companyId=…&doc=letter → the Anschreiben (letter folio)
 *
 * DISPOSITION:
 *  - default            → `Content-Disposition: attachment` (explicit
 *    download via "Export PDF" / window.open)
 *  - &preview=1         → `Content-Disposition: inline` (the in-app Step 4
 *    preview). A browser refuses to render an `attachment` response inside
 *    an iframe — it downloads the file and leaves the frame blank. The PDF
 *    bytes are identical in both modes (same renderer call, same stored
 *    document version); only the disposition header differs.
 */

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limited = await checkRateLimit("pdf_export", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const url = new URL(request.url);
  const companyId = url.searchParams.get("companyId") ?? "";
  const doc = url.searchParams.get("doc");
  const preview = url.searchParams.get("preview") === "1";
  if (!UUID_RE.test(companyId) || (doc !== "cv" && doc !== "letter")) {
    return NextResponse.json({ error: "companyId and doc (cv|letter) are required." }, { status: 400 });
  }

  /** The only difference between preview and export: the disposition. */
  const disposition = (filename: string) =>
    `${preview ? "inline" : "attachment"}; filename="${encodeURIComponent(filename)}"`;

  const bundle = await getAutoBewerbCompany(user.id, companyId);
  if (!bundle) return NextResponse.json({ error: "Unternehmen nicht gefunden." }, { status: 404 });

  try {
    if (doc === "cv") {
      const cv = await getLatestAutoBewerbCv(user.id, companyId);
      if (!cv) {
        return NextResponse.json(
          { error: "Es ist noch kein Lebenslauf für dieses Unternehmen generiert.", code: "no_document" },
          { status: 404 },
        );
      }
      // The stored photo reference is resolved ownership-scoped HERE (the
      // renderer only ever receives verified bytes; a missing object simply
      // means "no photo"). Preview and export use the SAME resolution —
      // the document is byte-identical by construction.
      const photoDataUrl = await resolveAutoBewerbPhotoDataUrl(user.id, cv.personal.photo).catch(
        () => null,
      );
       const cvFilename = cvPdfFilename(cv.personal.fullName);
       const cvHeaders = (status: number) => ({
         status,
         headers: {
           "Content-Type": BEW_LETTER_PDF_MIME,
           "Content-Disposition": disposition(cvFilename),
           "Cache-Control": "no-store",
         },
       });
       try {
         const bytes = await generateCvPdf(cv, { photoDataUrl });
         return new NextResponse(Buffer.from(bytes), cvHeaders(200));
       } catch (error) {
         // OVERFLOW POLICY (completeness over one page): when the densest
         // readable tier still overflows, NOTHING is deleted or shortened —
         // the renderer's EXISTING multi-page mode (running header + page
         // numbers, every section rendered) takes over. Preview and export
         // stay byte-identical (same document, same renderer call).
         if (error instanceof CvPdfOverflowError) {
           const bytes = await generateCvPdf(cv, { photoDataUrl, allowMultiPage: true });
           return new NextResponse(Buffer.from(bytes), cvHeaders(200));
         }
         throw error;
       }
    }

    // letter
    const letterDoc = await getLatestAutoBewerbDocument(user.id, companyId, "cover_letter");
    const letter = letterDoc ? autoBewerbLetterSchema.safeParse(letterDoc.content) : null;
    if (!letter?.success) {
      return NextResponse.json(
        { error: "Es ist noch kein Anschreiben für dieses Unternehmen generiert.", code: "no_document" },
        { status: 404 },
      );
    }
    const extract = bundle.company.ad_extracted;
    const admin = createAdminClient();
    const [{ data: prof }, { data: abProf }] = await Promise.all([
      admin
        .from("profiles")
        .select("full_name, email, phone, street, postal_code, city, country")
        .eq("id", user.id)
        .maybeSingle(),
      admin
        .from("auto_bewerb_profiles")
        .select("extracted")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    const pr = (prof ?? {}) as Record<string, string | null | undefined>;
    const rawGender = (abProf as { extracted?: { candidate?: { gender?: unknown } } } | null)
      ?.extracted?.candidate?.gender;
    const applicantGender = rawGender === "male" || rawGender === "female" ? rawGender : null;
    // The genuine uploaded signature (if any) — embedded into the PDF between
    // the closing and the verified name. The preview and the export render
    // the SAME bytes (same renderer call).
    const signatureImage = await getAutoBewerbSignatureImage(user.id);
    const letterMode = detectLetterApplicationMode(letter.data);
    const isJobLetter = letterMode === "arbeit";
    const fallbackRole = isJobLetter ? "Fachkraft" : "Auszubildende:r";
    const headerInfo = resolveCompanyHeaderInfo({
      extract,
      companyFallback: bundle.company.company,
      adRaw: bundle.company.ad_raw,
    });
    const cleanSubject =
      buildCoverLetterSubject({ extract, applicationMode: letterMode, gender: applicantGender }) ||
      (isJobLetter ? `Bewerbung als ${fallbackRole}` : "Bewerbung um einen Ausbildungsplatz");
    const polishedText = polishGermanCoverLetter(letter.data.text, {
      applicationMode: letterMode,
      candidateName: pr.full_name ?? undefined,
      contactPerson: headerInfo.contactPerson,
    });
    const folio = buildLetterFolio({
      applicantName: pr.full_name ?? null,
      applicantEmail: pr.email ?? null,
      applicantStreet: pr.street ?? null,
      applicantPostalCode: pr.postal_code ?? null,
      applicantCity: pr.city ?? null,
      applicantCountry: pr.country ?? null,
      applicantPhone: pr.phone ?? null,
      companyName: headerInfo.companyName,
      companyContactName: headerInfo.contactPerson || null,
      companyAddress: headerInfo.companyAddress || null,
      subject: cleanSubject,
      bodyHtml: emailBodyToHtml(polishedText),
      signatureImage,
    });
    const bytes = await generateLetterPdf(folio, { singlePage: true });
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": BEW_LETTER_PDF_MIME,
        "Content-Disposition": disposition(letterPdfFilename(extract?.company || bundle.company.company)),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[auto-bewerb] PDF export failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "PDF konnte nicht erstellt werden." }, { status: 502 });
  }
}
