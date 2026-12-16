"use client";

/**
 * Anschreiben Builder — the single cover-letter document.
 *
 *  - LEFT: accordion of eight clean sections (Absender, Datum, Empfänger,
 *    Betreff, Anrede, Anschreiben, Grußformel, Unterschrift). Each card
 *    shows a useful summary when collapsed and expands into an editor with
 *    a "Fertig" action — the reference interaction from the mockups.
 *  - RIGHT: live A4 preview rendered by the pure <CoverLetterDocument> —
 *    the exact same component is portalled onto <body> for print, so the
 *    exported PDF is byte-for-byte the preview.
 *  - Persistence: per-user localStorage (aha:cover-letter:<userId>),
 *    debounced autosave, defensive sanitization on load.
 *  - Data: "Profil übernehmen" imports the latest scanner candidate
 *    profile, "Aus Lebenslauf übernehmen" copies the user's CV sender
 *    data. Both fill EMPTY fields only — nothing is ever invented.
 *  - AI: optional "Mit KI erstellen" / "Text verbessern" (server route
 *    /api/ai/cover-letter) grounded exclusively in the user's real
 *    profile, CV and supplied target info.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/icon";
import {
  Button,
  Card,
  Input,
  LoadingState,
  Textarea,
} from "@/components/ui";
import {
  CoverLetterDocument,
  CL_SHEET_MIN_HEIGHT,
  CL_SHEET_WIDTH,
} from "@/components/cover-letter-document";
import { candidateProfileSchema } from "@/lib/bewerbung-schema";
import { useScaledSheet } from "@/lib/use-scaled-sheet";
import { cvHasContent, sanitizeCvDocument } from "@/lib/templates/cv";
import {
  clEmpty,
  clHasContent,
  copyCvToCl,
  formatGermanDate,
  GREETING_PRESETS,
  importCandidateProfileToCl,
  isValidIsoDate,
  parseAiBody,
  recipientSummary,
  sanitizeClDocument,
  senderSummary,
  type ClAiLanguage,
  type ClAiSettings,
  type ClDocument,
  type ClRecipient,
  type ClSender,
  type ClSignature,
  type ClTone,
} from "@/lib/templates/cover-letter";

interface CoverLetterBuilderProps {
  userId: string;
}

const clStorageKey = (userId: string) => `aha:cover-letter:${userId}`;
const clStartedKey = (userId: string) => `aha:cover-letter-started:${userId}`;
/** The CV builder's storage contract (its source of truth for "copy from CV"). */
const cvStorageKey = (userId: string) => `aha:cv:${userId}`;

type ClSectionKey =
  | "sender"
  | "date"
  | "recipient"
  | "subject"
  | "greeting"
  | "body"
  | "closing"
  | "signature";
type ClSectionIcon = Record<ClSectionKey, IconName>;

const SECTION_ICONS: ClSectionIcon = {
  sender: "user",
  date: "clock",
  recipient: "briefcase",
  subject: "file",
  greeting: "mail",
  body: "edit",
  closing: "send",
  signature: "image",
};

const TONES: readonly ClTone[] = ["professional", "formal", "engaged"];
const AI_LANGUAGES: readonly ClAiLanguage[] = ["de", "en"];

// ---------------------------------------------------------------------------
// Collapsible section card (reference interaction: summary → expand → done)
// ---------------------------------------------------------------------------

function ClSection({
  section,
  title,
  summary,
  open,
  onToggle,
  onSectionRef,
  children,
}: {
  section: ClSectionKey;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  onSectionRef?: (el: HTMLDivElement | null) => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const filled = Boolean(summary);
  return (
    <Card
      className={`overflow-hidden rounded-2xl border bg-surface p-0 shadow-[var(--shadow-card)] transition-all duration-200 ${
        open
          ? "border-accent/45 shadow-[var(--shadow-float)]"
          : "border-line hover:border-line-strong/80"
      }`}
    >
      <div ref={onSectionRef} className="scroll-mt-24" />
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-start transition-colors sm:px-5 ${
          open ? "bg-surface-2/35" : "hover:bg-surface-2/45"
        }`}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Icon name={SECTION_ICONS[section]} size={16} />
            {filled && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -end-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-surface"
              >
                <Icon name="check" size={8} strokeWidth={3.5} />
              </span>
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold tracking-tight text-ink">
              {title}
            </span>
            <span
              className={`mt-0.5 block truncate text-xs ${filled ? "text-ink-soft" : "text-faint"}`}
            >
              {summary || t("coverLetter.notAdded")}
            </span>
          </span>
        </span>
        <Icon
          name="chevron"
          size={15}
          strokeWidth={2.2}
          className={`shrink-0 text-faint transition-transform duration-200 ${
            open ? "rotate-180 text-accent" : ""
          }`}
        />
      </button>
      {open && (
        <div className="border-t border-line/70 p-4 sm:p-5">
          {children}
          <Button className="mt-4 w-full" onClick={onToggle}>
            <Icon name="check" size={15} strokeWidth={2.5} />
            {t("coverLetter.done")}
          </Button>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// AI generation modal (settings persist with the document)
// ---------------------------------------------------------------------------

/**
 * Mounted conditionally by the builder (remounts per open), so the form
 * state is seeded from `initial` at mount — no state-seeding effect needed.
 */
function AiLetterModal({
  onClose,
  initial,
  companySuggestion,
  hasBody,
  busy,
  onGenerate,
}: {
  onClose: () => void;
  initial: ClAiSettings;
  companySuggestion: string;
  hasBody: boolean;
  busy: boolean;
  onGenerate: (settings: ClAiSettings) => void;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState(initial.position);
  const [company, setCompany] = useState(
    initial.company || companySuggestion,
  );
  const [jobDescription, setJobDescription] = useState(initial.jobDescription);
  const [tone, setTone] = useState<ClTone>(initial.tone);
  const [language, setLanguage] = useState<ClAiLanguage>(initial.language);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) =>
      event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const selectClass =
    "h-12 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10";

  return (
    /* The bottom nav (app-shell) is `fixed inset-x-3 bottom-3` with
       paddingBottom max(0.5rem, env(safe-area-inset-bottom)), and it
       PAINTS above this overlay — the shell's content wrapper is a
       `relative z-10` stacking context that traps the overlay's z-50.
       So the contract is geometric, not z-index (same fix as the
       applications confirm dialog, see
       tests/confirm-dialog-mobile.test.tsx): below `lg` (where the nav
       exists) reserve the nav's FULL footprint + margin via bottom
       padding, including the iOS safe-area inset. Desktop has no nav →
       `p-4` is restored at `lg`, so the desktop layout is unchanged. */
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(6rem_+_env(safe-area-inset-bottom))] lg:pb-4">
      <button
        className="absolute inset-0 bg-navy/45 backdrop-blur-[2px] dark:bg-black/60"
        aria-label={t("common.close")}
        onClick={onClose}
      />
      {/* Scrollable card: capped at the overlay's free area
          (min(100%, …)) with a dynamic-viewport (dvh) cap where
          supported (vh fallback before that), so on mobile Safari the
          dialog fits the CURRENT visible viewport — including with the
          keyboard open, where the fixed overlay's layout viewport
          shrinks and the 100% term re-bounds the card — and the
          Cancel/Generate row can always be scrolled fully above the
          bottom nav. No hard-coded height, so nothing breaks when the
          keyboard appears. Desktop: content is normally shorter than
          the cap → identical appearance, no scrollbar. */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("coverLetter.aiModalTitle")}
        className="relative z-10 max-h-[min(100%,calc(100vh_-_2.5rem))] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-5 shadow-2xl outline-none sm:p-7 supports-[height:100dvh]:max-h-[min(100%,calc(100dvh_-_2.5rem))]"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-ink sm:text-xl">
            {t("coverLetter.aiModalTitle")}
          </h2>
          <button
            className="rounded-lg p-1.5 text-faint transition-colors hover:bg-surface-2 hover:text-ink"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <Icon name="x" size={17} strokeWidth={2} />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Input
              label={t("coverLetter.aiPosition")}
              placeholder={t("coverLetter.aiPositionPlaceholder")}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
            />
          </div>
          <Input
            label={t("coverLetter.aiCompany")}
            placeholder={t("coverLetter.aiCompanyPlaceholder")}
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
          <div>
            <span className="mb-2 block text-sm font-semibold text-ink-soft">
              {t("coverLetter.aiTone")}
            </span>
            <select
              className={selectClass}
              value={tone}
              onChange={(e) => setTone(e.target.value as ClTone)}
              aria-label={t("coverLetter.aiTone")}
            >
              {TONES.map((value) => (
                <option key={value} value={value}>
                  {t(`coverLetter.aiTone${value[0].toUpperCase()}${value.slice(1)}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Textarea
              label={`${t("coverLetter.aiJobDescription")}`}
              hint={t("coverLetter.aiJobDescriptionHint")}
              placeholder=""
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              className="min-h-28"
            />
          </div>
          <div>
            <span className="mb-2 block text-sm font-semibold text-ink-soft">
              {t("coverLetter.aiLanguage")}
            </span>
            <select
              className={selectClass}
              value={language}
              onChange={(e) => setLanguage(e.target.value as ClAiLanguage)}
              aria-label={t("coverLetter.aiLanguage")}
            >
              {AI_LANGUAGES.map((value) => (
                <option key={value} value={value}>
                  {value === "de"
                    ? t("coverLetter.aiLanguageDe")
                    : t("coverLetter.aiLanguageEn")}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="mt-4 rounded-xl bg-accent-soft/50 p-3 text-xs leading-5 text-ink-soft">
          {t("coverLetter.aiNote")}
        </p>
        {hasBody && (
          <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-400">
            {t("coverLetter.aiReplaceWarning")}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() =>
              onGenerate({ position, company, jobDescription, tone, language })
            }
            disabled={busy}
          >
            <Icon name="spark" size={15} />
            {t("coverLetter.aiGenerate")}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function CoverLetterBuilder({ userId }: CoverLetterBuilderProps) {
  const { t } = useI18n();

  const [doc, setDocState] = useState<ClDocument>(clEmpty);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [openSection, setOpenSection] = useState<ClSectionKey | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState<"" | "generate" | "improve">("");
  const [aiError, setAiError] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importNotice, setImportNotice] = useState<"" | "notfound" | "error" | "cvenotfound">("");
  const [sigError, setSigError] = useState<"" | "large" | "invalid">("");

  const hasContent = clHasContent(doc);
  const showWorkspace = ready && (started || hasContent);

  const sectionEls = useRef<Record<ClSectionKey, HTMLDivElement | null>>({
    sender: null,
    date: null,
    recipient: null,
    subject: null,
    greeting: null,
    body: null,
    closing: null,
    signature: null,
  });
  const bindSection = useCallback(
    (key: ClSectionKey) => (el: HTMLDivElement | null) => {
      sectionEls.current[key] = el;
    },
    [],
  );
  const jumpToSection = useCallback((key: ClSectionKey) => {
    setMobileView("edit");
    setOpenSection(key);
    window.setTimeout(() => {
      sectionEls.current[key]?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 40);
  }, []);

  const previewOuterRef = useRef<HTMLDivElement | null>(null);
  const previewSheetRef = useRef<HTMLDivElement | null>(null);
  const signatureFileRef = useRef<HTMLInputElement | null>(null);
  const preview = useScaledSheet(previewOuterRef, previewSheetRef, {
    sheetWidth: CL_SHEET_WIDTH,
    sheetMinHeight: CL_SHEET_MIN_HEIGHT,
    active: mobileView === "preview",
    remountKey: `${ready}:${showWorkspace}`,
  });

  // ---- Load persisted document (post-hydration; server render stays empty) --
  useEffect(() => {
    let loaded = clEmpty();
    let hadStored = false;
    try {
      const raw = window.localStorage.getItem(clStorageKey(userId));
      hadStored = Boolean(raw);
      // The persisted value is a JSON string (written by the autosave above)
      // and the sanitizer takes the parsed object — exactly like the CV
      // builder's restore path. Corrupt JSON falls into the catch below.
      if (raw) loaded = sanitizeClDocument(JSON.parse(raw)) ?? clEmpty();
    } catch {
      /* corrupt storage — start fresh */
    }
    const initialStarted =
      clHasContent(loaded) ||
      (hadStored && window.localStorage.getItem(clStartedKey(userId)) === "true");
    // Intentional post-hydration restore (localStorage); the server render
    // uses the empty document on purpose (no mismatch).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDocState(loaded);
    setStarted(initialStarted);
    setReady(true);
  }, [userId]);

  // ---- Autosave (debounced) + save indicator --------------------------------
  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(clStorageKey(userId), JSON.stringify(doc));
        window.localStorage.setItem(clStartedKey(userId), started ? "true" : "false");
      } catch {
        /* storage full/unavailable — in-memory doc still works */
      }
      setSaveState("saved");
    }, 400);
    return () => window.clearTimeout(timer);
  }, [doc, started, ready, userId]);

  // ---- Body class for the print scope ---------------------------------------
  useEffect(() => {
    document.body.classList.add("cl-builder-active");
    return () => document.body.classList.remove("cl-builder-active");
  }, []);

  // ---- Update helpers --------------------------------------------------------
  const setSender = useCallback(
    (patch: Partial<ClSender>) =>
      setDocState((d) => ({ ...d, sender: { ...d.sender, ...patch } })),
    [],
  );
  const setRecipient = useCallback(
    (patch: Partial<ClRecipient>) =>
      setDocState((d) => ({ ...d, recipient: { ...d.recipient, ...patch } })),
    [],
  );
  const setSignature = useCallback(
    (patch: Partial<ClSignature>) =>
      setDocState((d) => ({ ...d, signature: { ...d.signature, ...patch } })),
    [],
  );
  const setDate = useCallback(
    (value: string) => {
      if (!isValidIsoDate(value)) return;
      setDocState((d) => ({ ...d, date: value }));
    },
    [],
  );
  const setField =
    (key: "subject" | "greeting" | "closing") =>
    (value: string) =>
      setDocState((d) => ({ ...d, [key]: value }));

  const setParagraph = useCallback((index: number, value: string) => {
    setDocState((d) => {
      const next = d.body.length ? d.body.slice() : [""];
      next[index] = value;
      return { ...d, body: next };
    });
  }, []);
  const addParagraph = useCallback(() => {
    setDocState((d) => ({ ...d, body: [...(d.body.length ? d.body : [""]), ""] }));
  }, []);
  const removeParagraph = useCallback((index: number) => {
    setDocState((d) =>
      d.body.length > 1
        ? { ...d, body: d.body.filter((_, j) => j !== index) }
        : d,
    );
  }, []);

  // ---- Imports (never invent, never overwrite) --------------------------------
  const fetchLatestProfile = useCallback(async () => {
    const supabase = createClient();
    // Owner-scoped read via the existing RLS policy on candidate_profiles
    // (same contract the CV builder uses).
    const { data, error } = await supabase
      .from("candidate_profiles")
      .select("profile_json, updated_at")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const parsed = candidateProfileSchema.safeParse(
      (data as { profile_json: unknown } | null)?.profile_json,
    );
    return parsed.success ? parsed.data : null;
  }, []);

  const runProfileImport = useCallback(async () => {
    setImportBusy(true);
    setImportNotice("");
    try {
      const profile = await fetchLatestProfile();
      if (!profile) {
        setImportNotice("notfound");
        return;
      }
      // Fills empty sender fields only; a successful import always means the
      // user is working on a letter, so the workspace opens.
      setDocState((d) => importCandidateProfileToCl(profile, d));
      setStarted(true);
    } catch {
      setImportNotice("error");
    } finally {
      setImportBusy(false);
    }
  }, [fetchLatestProfile]);

  const runCvCopy = useCallback(() => {
    setImportNotice("");
    let cv: ReturnType<typeof sanitizeCvDocument> = null;
    try {
      const raw = window.localStorage.getItem(cvStorageKey(userId));
      if (raw) cv = sanitizeCvDocument(JSON.parse(raw));
    } catch {
      cv = null;
    }
    if (!cv || !cvHasContent(cv)) {
      setImportNotice("cvenotfound");
      return;
    }
    setDocState((d) => copyCvToCl(cv, d));
    setStarted(true);
  }, [userId]);

  // ---- AI ----------------------------------------------------------------------
  const callAi = useCallback(
    async (mode: "generate" | "improve", settings: ClAiSettings) => {
      setAiBusy(mode);
      setAiError("");
      try {
        let cvRaw: unknown;
        try {
          cvRaw = JSON.parse(window.localStorage.getItem(cvStorageKey(userId)) ?? "null");
        } catch {
          cvRaw = null;
        }
        const response = await fetch("/api/ai/cover-letter", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode,
            position: settings.position,
            company: settings.company,
            jobDescription: settings.jobDescription,
            tone: settings.tone,
            language: settings.language,
            body:
              mode === "improve"
                ? doc.body.map((p) => p.trim()).filter(Boolean).join("\n\n")
                : undefined,
            cv: cvRaw,
          }),
        });
        const json = (await response.json().catch(() => ({}))) as {
          text?: string;
          error?: string;
        };
        if (!response.ok || !json.text) throw new Error(json.error || "AI failed");
        const paragraphs = parseAiBody(json.text);
        if (paragraphs.length === 0) throw new Error("empty AI response");
        setDocState((d) => ({ ...d, ai: settings, body: paragraphs }));
        setStarted(true);
        setAiModalOpen(false);
      } catch {
        setAiError(t("coverLetter.aiFailed"));
      } finally {
        setAiBusy("");
      }
    },
    [doc.body, setDocState, t, userId],
  );

  const improveText = useCallback(async () => {
    setAiError("");
    await callAi("improve", doc.ai);
  }, [callAi, doc.ai]);

  // ---- Signature image -----------------------------------------------------------
  const handleSignatureFile = useCallback((file: File) => {
    if (file.type !== "image/jpeg" && file.type !== "image/png") {
      setSigError("invalid");
      return;
    }
    if (file.size > 1_000_000) {
      setSigError("large");
      return;
    }
    setSigError("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string")
        setSignature({ kind: "image", image: reader.result });
    };
    reader.readAsDataURL(file);
  }, [setSignature]);

  // ---- Empty state actions ---------------------------------------------------------
  const handleCreate = useCallback(() => {
    try {
      window.localStorage.setItem(clStartedKey(userId), "true");
    } catch {
      /* ignore */
    }
    setStarted(true);
    setOpenSection("sender");
  }, [userId]);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // ---- Collapsed-card summaries ------------------------------------------------------
  const paragraphsCount = doc.body.filter((p) => p.trim()).length;
  const summaryFor = useCallback(
    (key: ClSectionKey): string => {
      switch (key) {
        case "sender":
          return senderSummary(doc);
        case "date":
          return formatGermanDate(doc.date);
        case "recipient":
          return recipientSummary(doc);
        case "subject":
          return doc.subject.trim();
        case "greeting":
          return doc.greeting.trim();
        case "body":
          return paragraphsCount === 0
            ? ""
            : paragraphsCount === 1
              ? t("coverLetter.paragraphsOne")
              : t("coverLetter.paragraphsMany", { n: paragraphsCount });
        case "closing":
          return doc.closing.trim();
        case "signature":
          if (doc.signature.kind === "text" && doc.signature.text.trim())
            return doc.signature.text.trim();
          if (doc.signature.kind === "image" && doc.signature.image)
            return t("coverLetter.signatureImage");
          return "";
      }
    },
    [doc, paragraphsCount, t],
  );

  const titleFor = (key: ClSectionKey): string =>
    t(`coverLetter.section${key[0].toUpperCase()}${key.slice(1)}`);

  const toggleSection = (key: ClSectionKey) =>
    setOpenSection((current) => (current === key ? null : key));

  const greetingIsPreset = GREETING_PRESETS.includes(doc.greeting);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (!ready) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LoadingState />
      </div>
    );
  }

  const paragraphs = doc.body.length ? doc.body : [""];
  const sectionOrder: ClSectionKey[] = [
    "sender",
    "date",
    "recipient",
    "subject",
    "greeting",
    "body",
    "closing",
    "signature",
  ];
  const completedCount = sectionOrder.filter((key) => Boolean(summaryFor(key))).length;
  const previewScalePct = Math.max(10, Math.min(100, Math.round(preview.scale * 100)));

  return (
    <div className="space-y-5">
      {/* ============================ Studio Header ===========================
          Unified command bar: title + live autosave badge + mobile Edit/Preview
          pill + PDF download button, plus an integrated section progress &
          quick-jump strip when the workspace is open. */}
      <div className="rounded-2xl border border-line bg-surface/95 p-3.5 shadow-[var(--shadow-card)] sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Icon name="send" size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold tracking-tight text-ink sm:text-lg">
                  {t("coverLetter.builderTitle")}
                </h2>
                {showWorkspace && (
                  <span className="inline-flex items-center rounded-full border border-line bg-surface-2/70 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-muted">
                    {completedCount} / {sectionOrder.length}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted sm:text-sm">
                {t("coverLetter.builderSubtitle")}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:justify-end">
            {saveState !== "idle" && started && (
              <span
                role="status"
                className="hidden items-center gap-1.5 rounded-full border border-line/80 bg-surface-2/60 px-3 py-1 text-xs font-semibold text-muted sm:inline-flex"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    saveState === "saved" ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                  }`}
                />
                {saveState === "saved"
                  ? t("coverLetter.saved")
                  : t("coverLetter.saving")}
              </span>
            )}
            {started && (
              <div className="flex w-full rounded-full border border-line bg-surface p-1 shadow-sm sm:w-auto lg:hidden">
                <button
                  type="button"
                  aria-pressed={mobileView === "edit"}
                  onClick={() => setMobileView("edit")}
                  className={`flex flex-1 items-center justify-center rounded-full px-4 py-2 text-xs font-bold transition-colors sm:flex-none ${
                    mobileView === "edit"
                      ? "bg-navy text-white"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {t("coverLetter.tabEdit")}
                </button>
                <button
                  type="button"
                  aria-pressed={mobileView === "preview"}
                  onClick={() => setMobileView("preview")}
                  className={`flex flex-1 items-center justify-center rounded-full px-4 py-2 text-xs font-bold transition-colors sm:flex-none ${
                    mobileView === "preview"
                      ? "bg-navy text-white"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {t("coverLetter.tabPreview")}
                </button>
              </div>
            )}
            <Button
              variant="dark"
              onClick={handlePrint}
              disabled={!hasContent}
              className="w-full whitespace-nowrap sm:w-auto"
            >
              <Icon name="download" size={15} />
              {t("coverLetter.downloadPdf")}
            </Button>
          </div>
        </div>

        {showWorkspace && (
          <nav
            aria-label={t("coverLetter.builderTitle")}
            className="mt-3 flex items-center gap-1.5 overflow-x-auto border-t border-line/70 pt-3 pb-0.5"
          >
            {sectionOrder.map((key) => {
              const isOpen = openSection === key;
              const isFilled = Boolean(summaryFor(key));
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => jumpToSection(key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                    isOpen
                      ? "border-accent/40 bg-accent-soft text-accent"
                      : "border-line bg-surface-2/50 text-muted hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <Icon name={SECTION_ICONS[key]} size={11} />
                  <span>{titleFor(key)}</span>
                  {isFilled && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* ============================= Empty state ============================ */}
      {!showWorkspace ? (
        <Card className="mx-auto flex min-h-[52vh] max-w-xl flex-col items-center justify-center rounded-3xl border border-line bg-surface p-8 text-center shadow-[var(--shadow-card)] sm:p-10">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft text-accent shadow-xs">
            <Icon name="send" size={28} />
          </span>
          <h3 className="mt-6 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t("coverLetter.emptyTitle")}
          </h3>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
            {t("coverLetter.emptyText")}
          </p>
          <div className="mt-7 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
            <Button size="lg" onClick={handleCreate}>
              {t("coverLetter.createLetter")}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onClick={() => void runProfileImport()}
              disabled={importBusy}
            >
              {importBusy ? t("coverLetter.importing") : t("coverLetter.takeOverProfile")}
            </Button>
          </div>
          {importNotice === "notfound" && (
            <p role="status" className="mt-5 text-xs font-medium text-muted">
              {t("coverLetter.importNotFound")}
            </p>
          )}
          {importNotice === "error" && (
            <p role="alert" className="mt-5 text-xs font-medium text-danger">
              {t("coverLetter.importFailed")}
            </p>
          )}
        </Card>
      ) : (
        /* ============================ Workspace ============================ */
        <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
          {/* ------------------------------ Editor ----------------------------- */}
          <div className={`min-w-0 w-full ${mobileView === "edit" ? "" : "hidden lg:block"}`}>
            <div className="space-y-3">
              {/* Absender */}
              <ClSection
                section="sender"
                title={titleFor("sender")}
                summary={summaryFor("sender")}
                open={openSection === "sender"}
                onToggle={() => toggleSection("sender")}
                onSectionRef={bindSection("sender")}
              >
                <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-line/80 bg-surface-2/40 p-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={runCvCopy}
                    disabled={importBusy}
                  >
                    <Icon name="file" size={14} />
                    {t("coverLetter.copyFromCv")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void runProfileImport()}
                    disabled={importBusy}
                  >
                    <Icon name="upload" size={14} />
                    {importBusy ? t("coverLetter.importing") : t("coverLetter.takeOverProfile")}
                  </Button>
                </div>
                {importNotice && (
                  <p
                    role={importNotice === "error" || importNotice === "cvenotfound" ? "alert" : "status"}
                    className={`mb-4 -mt-1 text-xs font-medium ${importNotice === "notfound" ? "text-muted" : "text-danger"}`}
                  >
                    {importNotice === "cvenotfound"
                      ? t("coverLetter.cvNotFound")
                      : importNotice === "notfound"
                        ? t("coverLetter.importNotFound")
                        : t("coverLetter.importFailed")}
                  </p>
                )}
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Input
                      label={t("coverLetter.fullName")}
                      value={doc.sender.fullName}
                      onChange={(e) => setSender({ fullName: e.target.value })}
                    />
                  </div>
                  <Input
                    label={t("coverLetter.street")}
                    value={doc.sender.street}
                    onChange={(e) => setSender({ street: e.target.value })}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label={t("coverLetter.postalCode")}
                      value={doc.sender.postalCode}
                      onChange={(e) => setSender({ postalCode: e.target.value })}
                    />
                    <Input
                      label={t("coverLetter.city")}
                      value={doc.sender.city}
                      onChange={(e) => setSender({ city: e.target.value })}
                    />
                  </div>
                  <Input
                    label={t("coverLetter.country")}
                    value={doc.sender.country}
                    onChange={(e) => setSender({ country: e.target.value })}
                  />
                  <Input
                    label={t("coverLetter.email")}
                    type="email"
                    value={doc.sender.email}
                    onChange={(e) => setSender({ email: e.target.value })}
                  />
                  <Input
                    label={t("coverLetter.phone")}
                    type="tel"
                    value={doc.sender.phone}
                    onChange={(e) => setSender({ phone: e.target.value })}
                  />
                  <Input
                    label={t("coverLetter.linkedin")}
                    labelSuffix={t("coverLetter.optional")}
                    value={doc.sender.linkedin}
                    onChange={(e) => setSender({ linkedin: e.target.value })}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label={t("coverLetter.website")}
                      labelSuffix={t("coverLetter.optional")}
                      value={doc.sender.website}
                      onChange={(e) => setSender({ website: e.target.value })}
                    />
                  </div>
                </div>
              </ClSection>

              {/* Datum */}
              <ClSection
                section="date"
                title={titleFor("date")}
                summary={summaryFor("date")}
                open={openSection === "date"}
                onToggle={() => toggleSection("date")}
                onSectionRef={bindSection("date")}
              >
                <div className="grid gap-3.5 sm:grid-cols-2 sm:items-end">
                  <div>
                    <span className="mb-1.5 block text-sm font-semibold text-ink-soft">
                      {t("coverLetter.sectionDate")}
                    </span>
                    <input
                      type="date"
                      value={doc.date}
                      onChange={(e) => setDate(e.target.value)}
                      aria-label={t("coverLetter.sectionDate")}
                      className="h-10 w-full rounded-2xl border border-line-strong bg-surface px-3.5 text-sm text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10"
                    />
                  </div>
                  <div className="rounded-xl border border-line/80 bg-surface-2/40 px-3.5 py-2.5">
                    <p className="text-[11px] font-medium text-muted">{t("coverLetter.dateHint")}</p>
                    <p className="mt-0.5 text-sm font-bold text-ink">
                      {formatGermanDate(doc.date)}
                    </p>
                  </div>
                </div>
              </ClSection>

              {/* Empfänger */}
              <ClSection
                section="recipient"
                title={titleFor("recipient")}
                summary={summaryFor("recipient")}
                open={openSection === "recipient"}
                onToggle={() => toggleSection("recipient")}
                onSectionRef={bindSection("recipient")}
              >
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Input
                      label={t("coverLetter.company")}
                      value={doc.recipient.company}
                      onChange={(e) => setRecipient({ company: e.target.value })}
                    />
                  </div>
                  <Input
                    label={t("coverLetter.contactPerson")}
                    labelSuffix={t("coverLetter.optional")}
                    value={doc.recipient.contactPerson}
                    onChange={(e) => setRecipient({ contactPerson: e.target.value })}
                  />
                  <Input
                    label={t("coverLetter.department")}
                    labelSuffix={t("coverLetter.optional")}
                    value={doc.recipient.department}
                    onChange={(e) => setRecipient({ department: e.target.value })}
                  />
                  <Input
                    label={t("coverLetter.street")}
                    value={doc.recipient.street}
                    onChange={(e) => setRecipient({ street: e.target.value })}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label={t("coverLetter.postalCode")}
                      value={doc.recipient.postalCode}
                      onChange={(e) => setRecipient({ postalCode: e.target.value })}
                    />
                    <Input
                      label={t("coverLetter.city")}
                      value={doc.recipient.city}
                      onChange={(e) => setRecipient({ city: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label={t("coverLetter.country")}
                      value={doc.recipient.country}
                      onChange={(e) => setRecipient({ country: e.target.value })}
                    />
                  </div>
                </div>
              </ClSection>

              {/* Betreff */}
              <ClSection
                section="subject"
                title={titleFor("subject")}
                summary={summaryFor("subject")}
                open={openSection === "subject"}
                onToggle={() => toggleSection("subject")}
                onSectionRef={bindSection("subject")}
              >
                <Input
                  label={t("coverLetter.sectionSubject")}
                  placeholder={t("coverLetter.subjectPlaceholder")}
                  value={doc.subject}
                  onChange={(e) => setField("subject")(e.target.value)}
                />
              </ClSection>

              {/* Anrede */}
              <ClSection
                section="greeting"
                title={titleFor("greeting")}
                summary={summaryFor("greeting")}
                open={openSection === "greeting"}
                onToggle={() => toggleSection("greeting")}
                onSectionRef={bindSection("greeting")}
              >
                <div className="space-y-3.5">
                  <div>
                    <span className="mb-1.5 block text-sm font-semibold text-ink-soft">
                      {t("coverLetter.greetingSelect")}
                    </span>
                    <select
                      value={greetingIsPreset ? doc.greeting : "__custom__"}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value !== "__custom__") setField("greeting")(value);
                      }}
                      aria-label={t("coverLetter.greetingSelect")}
                      className="h-10 w-full rounded-2xl border border-line-strong bg-surface px-3.5 text-sm text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10"
                    >
                      {GREETING_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                      <option value="__custom__">{t("coverLetter.greetingCustom")}</option>
                    </select>
                  </div>
                  <Input
                    label={t("coverLetter.sectionGreeting")}
                    hint={t("coverLetter.greetingHint")}
                    value={doc.greeting}
                    onChange={(e) => setField("greeting")(e.target.value)}
                  />
                </div>
              </ClSection>

              {/* Anschreiben (body) */}
              <ClSection
                section="body"
                title={titleFor("body")}
                summary={summaryFor("body")}
                open={openSection === "body"}
                onToggle={() => toggleSection("body")}
                onSectionRef={bindSection("body")}
              >
                <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-accent/25 bg-accent-soft/35 p-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAiModalOpen(true)}
                    disabled={aiBusy !== ""}
                  >
                    <Icon name="spark" size={14} />
                    {aiBusy === "generate"
                      ? t("coverLetter.aiGenerating")
                      : t("coverLetter.aiCreate")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void improveText()}
                    disabled={aiBusy !== "" || paragraphsCount === 0}
                  >
                    <Icon name="edit" size={14} />
                    {aiBusy === "improve"
                      ? t("coverLetter.aiImproving")
                      : t("coverLetter.aiImprove")}
                  </Button>
                </div>
                {aiError && (
                  <p role="alert" className="mb-4 text-xs font-medium text-danger">
                    {aiError}
                  </p>
                )}
                <p className="mb-3 text-xs leading-5 text-muted">{t("coverLetter.bodyHint")}</p>
                <div className="space-y-3">
                  {paragraphs.map((paragraph, index) => (
                    <div
                      key={index}
                      className="rounded-xl border border-line bg-surface-2/35 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-surface px-1.5 text-[11px] font-bold tabular-nums text-muted">
                          {index + 1}
                        </span>
                        {paragraphs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeParagraph(index)}
                            aria-label={`${t("coverLetter.removeParagraph")} ${index + 1}`}
                            className="rounded-lg p-1 text-faint transition-colors hover:bg-surface hover:text-danger"
                          >
                            <Icon name="x" size={14} strokeWidth={2} />
                          </button>
                        )}
                      </div>
                      <Textarea
                        value={paragraph}
                        onChange={(e) => setParagraph(index, e.target.value)}
                        placeholder={
                          index === 0
                            ? t("coverLetter.bodyPlaceholder")
                            : ""
                        }
                        aria-label={`${t("coverLetter.sectionBody")} ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addParagraph}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-bold text-accent transition-colors hover:bg-accent-soft/50 hover:text-accent-deep"
                >
                  <Icon name="plus" size={13} strokeWidth={2.5} />
                  {t("coverLetter.addParagraph")}
                </button>
              </ClSection>

              {/* Grußformel */}
              <ClSection
                section="closing"
                title={titleFor("closing")}
                summary={summaryFor("closing")}
                open={openSection === "closing"}
                onToggle={() => toggleSection("closing")}
                onSectionRef={bindSection("closing")}
              >
                <Input
                  label={t("coverLetter.sectionClosing")}
                  hint={t("coverLetter.closingHint")}
                  value={doc.closing}
                  onChange={(e) => setField("closing")(e.target.value)}
                />
              </ClSection>

              {/* Unterschrift */}
              <ClSection
                section="signature"
                title={titleFor("signature")}
                summary={summaryFor("signature")}
                open={openSection === "signature"}
                onToggle={() => toggleSection("signature")}
                onSectionRef={bindSection("signature")}
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("coverLetter.sectionSignature")}>
                    {(
                      [
                        ["none", t("coverLetter.signatureNone")],
                        ["text", t("coverLetter.signatureText")],
                        ["image", t("coverLetter.signatureImage")],
                      ] as const
                    ).map(([kind, label]) => (
                      <button
                        key={kind}
                        type="button"
                        role="radio"
                        aria-checked={doc.signature.kind === kind}
                        onClick={() => {
                          setSignature({ kind });
                          setSigError("");
                          if (kind === "text" && !doc.signature.text.trim() && doc.sender.fullName.trim()) {
                            setSignature({ text: doc.sender.fullName.trim() });
                          }
                          if (kind === "image" && !doc.signature.image) {
                            window.setTimeout(() => signatureFileRef.current?.click(), 50);
                          }
                        }}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          doc.signature.kind === kind
                            ? "border-accent bg-accent-soft text-accent-deep"
                            : "border-line-strong bg-surface text-muted hover:text-ink"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {doc.signature.kind === "text" && (
                    <Input
                      label={t("coverLetter.signatureText")}
                      placeholder={t("coverLetter.signatureTextPlaceholder")}
                      value={doc.signature.text}
                      onChange={(e) => setSignature({ text: e.target.value })}
                    />
                  )}

                  {doc.signature.kind === "image" && (
                    <div className="rounded-xl border border-dashed border-line-strong/80 bg-surface-2/40 p-3.5">
                      <span className="mb-2.5 block text-xs font-bold text-ink-soft">
                        {t("coverLetter.signatureImage")}
                      </span>
                      <div className="flex flex-wrap items-center gap-3.5">
                        {doc.signature.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- user signature data URL, bounded size
                          <img
                            src={doc.signature.image}
                            alt={t("coverLetter.signatureImage")}
                            className="h-20 max-w-52 rounded-xl border border-line bg-surface object-contain p-1.5 shadow-xs"
                          />
                        ) : (
                          <div className="flex h-20 w-44 items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface/60 px-2 text-center text-xs text-faint">
                            {t("coverLetter.signatureHint")}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => signatureFileRef.current?.click()}
                          >
                            <Icon name="upload" size={14} />
                            {doc.signature.image
                              ? t("coverLetter.replaceSignature")
                              : t("coverLetter.uploadSignature")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger hover:bg-danger-soft hover:text-danger"
                            onClick={() =>
                              setSignature({ image: null, kind: "none" })
                            }
                          >
                            {t("coverLetter.removeSignature")}
                          </Button>
                        </div>
                      </div>
                      {sigError ? (
                        <p className="mt-2 text-xs font-medium text-danger">
                          {sigError === "large"
                            ? t("coverLetter.signatureTooLarge")
                            : t("coverLetter.signatureInvalid")}
                        </p>
                      ) : (
                        <p className="mt-2 text-[11px] text-muted">{t("coverLetter.signatureHint")}</p>
                      )}
                      <input
                        ref={signatureFileRef}
                        type="file"
                        accept="image/png,image/jpeg"
                        className="sr-only"
                        aria-label={t("coverLetter.uploadSignature")}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleSignatureFile(file);
                          e.target.value = "";
                        }}
                      />
                    </div>
                  )}
                </div>
              </ClSection>
            </div>
          </div>

          {/* ----------------------------- Preview ----------------------------- */}
          <div
            className={`min-w-0 ${mobileView === "preview" ? "" : "hidden lg:block"}`}
          >
            <div className="overflow-hidden rounded-3xl border border-line bg-surface-2/60 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 bg-surface/90 px-3.5 py-2.5 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                  />
                  <span className="truncate text-xs font-bold text-ink">
                    {t("coverLetter.tabPreview")}
                  </span>
                  <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-muted">
                    DIN 5008 · A4
                  </span>
                </div>
                <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted">
                  {previewScalePct}%
                </span>
              </div>
              <div className="p-3 sm:p-4 lg:p-5">
                {/* Same direction-independent preview geometry as the CV
                    builder (see the shared block there): clip-guarded outer →
                    flex centering layer → tight scaled frame with
                    DIRECTION: LTR (the verified RTL fix — the frame is the
                    containing block that anchors the 794px sheet; its
                    direction must be direction-neutral) → uniform transform
                    of the true 794px sheet. */}
                <div ref={previewOuterRef} className="w-full overflow-x-clip">
                  <div className="flex w-full justify-center">
                    <div
                      className="overflow-hidden rounded-[6px] ring-1 ring-black/10 dark:ring-white/15"
                      style={{
                        direction: "ltr",
                        width: CL_SHEET_WIDTH * preview.scale,
                        height: preview.sheetHeight * preview.scale,
                      }}
                    >
                      <div
                        ref={previewSheetRef}
                        className="shadow-[0_18px_50px_rgba(16,32,59,0.18)] dark:shadow-[0_20px_56px_rgba(0,0,0,0.65)]"
                        style={{
                          width: CL_SHEET_WIDTH,
                          transform: `scale(${preview.scale})`,
                          transformOrigin: "top left",
                        }}
                      >
                        <CoverLetterDocument doc={doc} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =============================== Modals =============================== */}
      {aiModalOpen && (
        <AiLetterModal
          onClose={() => setAiModalOpen(false)}
          initial={doc.ai}
          companySuggestion={doc.recipient.company.trim()}
          hasBody={paragraphsCount > 0}
          busy={aiBusy === "generate"}
          onGenerate={(settings) => void callAi("generate", settings)}
        />
      )}

      {/* ======================= Print root (portal) ========================= */}
      {/* Rendered onto <body> outside the app shell; visible only in
          @media print (see globals.css). Same component as the preview,
          so the exported PDF is the letter with nothing else. */}
      {typeof document !== "undefined" &&
        createPortal(
          <div className="cl-print-root" aria-hidden="true">
            <CoverLetterDocument doc={doc} />
          </div>,
          document.body,
        )}
    </div>
  );
}
