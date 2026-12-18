import { NextResponse } from "next/server";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SUPPORTED_LANGUAGES, type Language } from "@/lib/i18n/meta";

/**
 * GET /api/i18n/[lang]
 *
 * Serves a SINGLE UI language dictionary as immutable/edge-cached JSON so the
 * browser never downloads all 4 languages (670 KB) in the initial JS bundle.
 * Initial page load already receives the active language from RootLayout; this
 * endpoint is only called once when a user switches to another language.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ lang: string }> },
) {
  const { lang } = await context.params;
  if (!(SUPPORTED_LANGUAGES as readonly string[]).includes(lang)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const hasVersion = new URL(request.url).searchParams.has("v");
  return NextResponse.json(dictionaries[lang as Language], {
    headers: {
      "Cache-Control": hasVersion
        ? "public, max-age=31536000, s-maxage=31536000, immutable"
        : "public, max-age=300, s-maxage=3600, stale-while-revalidate=300",
    },
  });
}
