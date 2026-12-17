"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase,
  Check,
  CheckCircle2,
  Download,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  DECKBLATT_FIELDS,
  DECKBLATT_SECTORS,
  buildDefaultHeadline,
  defaultAnlagenList,
  getDeckblattField,
  getDeckblattSector,
  type DeckblattApplicationMode,
} from "@/lib/deckblatt-studio/fields";
import {
  DECKBLATT_STUDIO_TEMPLATES,
  getDeckblattStudioTemplate,
  getTemplatesForSector,
  type DeckblattStudioTemplate,
  type DeckblattTemplateCategory,
} from "@/lib/deckblatt-studio/templates";
import {
  exportDeckblattStudioPdf,
  renderDeckblattStudioPng,
  type DeckblattStudioPayload,
} from "@/lib/deckblatt-studio/exporter";

export interface DeckblattInitialProfile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  nationality: string;
  dateOfBirth: string;
  goal: DeckblattApplicationMode;
  skills: string[];
  suggestedFieldId: string;
  customProfession: string;
  hasScannerProfile: boolean;
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** Downscale large smartphone portraits cleanly on-device (max 1000px) so
 *  canvas rendering and A4 PDF generation stay crisp and instant. */
async function readAndResizePortrait(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("invalid_type");
  }
  if (file.size > MAX_PHOTO_BYTES) {
    throw new Error("too_large");
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("read_error"));
    reader.onerror = () => reject(new Error("read_error"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("read_error"));
    el.src = rawUrl;
  });

  const maxDim = 1000;
  const scale = Math.min(
    1,
    maxDim / Math.max(1, img.naturalWidth, img.naturalHeight),
  );
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return rawUrl;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.92);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function photoShapeClass(shape: DeckblattStudioTemplate["photoShape"]): string {
  if (shape === "circle") return "rounded-full";
  if (shape === "arch") return "rounded-t-full rounded-b-sm";
  if (shape === "rounded") return "rounded-md";
  return "rounded-[3px]";
}

/** Crisp architectural mini-preview reflecting each template's real layout & palette. */
function TemplateThumbnail({
  tpl,
  active,
}: {
  tpl: DeckblattStudioTemplate;
  active: boolean;
}) {
  const p = tpl.palette;
  const shapeCls = photoShapeClass(tpl.photoShape);
  return (
    <div
      aria-hidden="true"
      className={`relative aspect-[210/297] w-full overflow-hidden rounded-lg border transition-all ${
        active ? "border-accent shadow-sm" : "border-line"
      }`}
      style={{ backgroundColor: p.pageBg }}
    >
      {tpl.layout === "executive-sidebar" ? (
        <>
          <div
            className="absolute inset-y-0 left-0 w-[36%]"
            style={{
              background: `linear-gradient(180deg, ${p.primary}, ${p.primaryDeep})`,
            }}
          />
          <div
            className="absolute inset-y-0 left-[36%] w-[2.5%]"
            style={{ backgroundColor: p.accent }}
          />
          <div
            className={`absolute left-[8%] top-[11%] h-[20%] w-[20%] border border-white/90 ${shapeCls}`}
            style={{ backgroundColor: "rgba(255,255,255,0.28)" }}
          />
          <div
            className="absolute left-[46%] top-[16%] h-[6%] w-[42%] rounded-full"
            style={{ backgroundColor: p.text }}
          />
          <div
            className="absolute left-[46%] top-[26%] h-[3%] w-[24%] rounded-full"
            style={{ backgroundColor: p.accent }}
          />
          <div
            className="absolute left-[46%] right-[10%] top-[46%] h-[20%] rounded-sm"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
          <div
            className="absolute bottom-[10%] left-[46%] right-[10%] h-[14%] rounded-sm"
            style={{ backgroundColor: p.accentSoft }}
          />
        </>
      ) : tpl.layout === "midnight-glass" ? (
        <>
          <div
            className="absolute inset-x-0 top-0 h-[43%]"
            style={{
              background: `linear-gradient(160deg, ${p.primary}, ${p.primaryDeep})`,
            }}
          />
          <div
            className="absolute inset-x-0 top-[43%] h-[2.5%]"
            style={{ backgroundColor: p.accent }}
          />
          <div className="absolute left-1/2 top-[12%] h-[5.5%] w-[52%] -translate-x-1/2 rounded-full bg-white/90" />
          <div
            className={`absolute left-1/2 top-[30%] h-[24%] w-[30%] -translate-x-1/2 border-2 border-white shadow-sm ${shapeCls}`}
            style={{ backgroundColor: p.cardBg }}
          />
          <div
            className="absolute bottom-[9%] left-[10%] right-[10%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : tpl.layout === "diagonal-sweep" ? (
        <>
          <div
            className="absolute inset-x-0 top-0 h-[43%]"
            style={{
              background: `linear-gradient(135deg, ${p.primary}, ${p.primaryDeep})`,
              clipPath: "polygon(0 0, 100% 0, 100% 74%, 0 100%)",
            }}
          />
          <div
            className={`absolute right-[9%] top-[16%] h-[26%] w-[31%] border-2 border-white shadow-sm ${shapeCls}`}
            style={{ backgroundColor: p.cardBg }}
          />
          <div className="absolute left-[9%] top-[14%] h-[6%] w-[44%] rounded-full bg-white/90" />
          <div
            className="absolute left-[9%] top-[24%] h-[3.5%] w-[34%] rounded-full"
            style={{ backgroundColor: p.accentSoft }}
          />
          <div className="absolute left-[9%] right-[9%] top-[54%] grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-3 rounded-[3px]"
                style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
              />
            ))}
          </div>
          <div
            className="absolute bottom-[9%] left-[9%] right-[9%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : tpl.layout === "luxury-frame" ? (
        <>
          <div
            className="absolute inset-[6%] border"
            style={{ borderColor: p.accent }}
          />
          <div
            className="absolute left-[6%] right-[6%] top-[6%] h-[19%]"
            style={{
              background: `linear-gradient(135deg, ${p.primary}, ${p.primaryDeep})`,
            }}
          />
          <div className="absolute left-1/2 top-[13%] h-[4.5%] w-[46%] -translate-x-1/2 rounded-full bg-white/90" />
          <div
            className={`absolute left-1/2 top-[29%] h-[25%] w-[30%] -translate-x-1/2 border ${shapeCls}`}
            style={{ backgroundColor: p.cardBg, borderColor: p.accent }}
          />
          <div
            className="absolute bottom-[11%] left-[12%] right-[12%] h-[20%] rounded-sm"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : tpl.layout === "blueprint-split" ? (
        <>
          <div
            className="absolute inset-x-0 top-0 h-[26%]"
            style={{
              background: `linear-gradient(135deg, ${p.primary}, ${p.primaryDeep})`,
            }}
          />
          <div
            className="absolute inset-x-0 top-[26%] h-[2.5%]"
            style={{ backgroundColor: p.accent }}
          />
          <div className="absolute left-[10%] top-[10%] h-[5.5%] w-[56%] rounded-full bg-white/90" />
          <div
            className={`absolute left-[10%] top-[33%] h-[26%] w-[30%] border ${shapeCls}`}
            style={{ backgroundColor: p.cardBg, borderColor: p.accent }}
          />
          <div className="absolute right-[10%] top-[35%] w-[44%] space-y-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-2.5 rounded-[3px]"
                style={{ backgroundColor: p.cardBg, borderLeft: `2px solid ${p.accent}` }}
              />
            ))}
          </div>
          <div
            className="absolute bottom-[9%] left-[10%] right-[10%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : tpl.layout === "editorial-magazine" ? (
        <>
          <div
            className="absolute left-[10%] right-[10%] top-[7%] h-[2.5%]"
            style={{ backgroundColor: p.primary }}
          />
          <div
            className="absolute left-[10%] top-[14%] h-[6.5%] w-[62%] rounded-full"
            style={{ backgroundColor: p.text }}
          />
          <div
            className="absolute left-[10%] top-[24%] h-[3%] w-[44%] rounded-full"
            style={{ backgroundColor: p.accent }}
          />
          <div
            className={`absolute right-[10%] top-[32%] h-[28%] w-[32%] border ${shapeCls}`}
            style={{ backgroundColor: p.cardBg, borderColor: p.accent }}
          />
          <div className="absolute left-[10%] top-[35%] w-[42%] space-y-1.5">
            <div className="h-2 w-full rounded-full" style={{ backgroundColor: p.border }} />
            <div className="h-2 w-4/5 rounded-full" style={{ backgroundColor: p.border }} />
            <div className="h-2 w-3/5 rounded-full" style={{ backgroundColor: p.accentSoft }} />
          </div>
          <div
            className="absolute bottom-[9%] left-[10%] right-[10%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : tpl.layout === "swiss-corridor" ? (
        <>
          <div
            className="absolute inset-y-0 left-0 w-[9%]"
            style={{ backgroundColor: p.primary }}
          />
          <div
            className="absolute inset-y-0 left-[9%] w-[2.5%]"
            style={{ backgroundColor: p.accent }}
          />
          <div
            className="absolute left-[17%] top-[11%] h-[6%] w-[58%] rounded-full"
            style={{ backgroundColor: p.text }}
          />
          <div
            className="absolute left-[17%] top-[21%] h-[2.5%] w-[22%] rounded-full"
            style={{ backgroundColor: p.accent }}
          />
          <div
            className={`absolute left-[17%] top-[30%] h-[26%] w-[30%] border ${shapeCls}`}
            style={{ backgroundColor: p.cardBg, borderColor: p.border }}
          />
          <div className="absolute right-[9%] top-[33%] w-[38%] space-y-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-2.5 rounded-[3px]"
                style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
              />
            ))}
          </div>
          <div
            className="absolute bottom-[9%] left-[17%] right-[9%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      ) : (
        /* curved-canopy */
        <>
          <div
            className="absolute inset-x-0 top-0 h-[31%] rounded-b-[45%]"
            style={{
              background: `linear-gradient(155deg, ${p.primary}, ${p.primaryDeep})`,
              borderBottom: `2.5px solid ${p.accent}`,
            }}
          />
          <div className="absolute left-1/2 top-[9%] h-[5%] w-[52%] -translate-x-1/2 rounded-full bg-white/90" />
          <div
            className={`absolute left-1/2 top-[19%] h-[23%] w-[30%] -translate-x-1/2 border-2 border-white shadow-sm ${shapeCls}`}
            style={{ backgroundColor: p.cardBg }}
          />
          <div
            className="absolute left-1/2 top-[48%] h-[4.5%] w-[56%] -translate-x-1/2 rounded-full"
            style={{ backgroundColor: p.primary }}
          />
          <div
            className="absolute bottom-[9%] left-[10%] right-[10%] h-[22%] rounded-md"
            style={{ backgroundColor: p.cardBg, border: `1px solid ${p.border}` }}
          />
        </>
      )}
    </div>
  );
}

export function DeckblattStudioClient({
  initialProfile,
}: {
  initialProfile: DeckblattInitialProfile;
}) {
  const { t, lang } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Step 1: Field & Application Mode
  const [applicationMode, setApplicationMode] =
    useState<DeckblattApplicationMode>(initialProfile.goal);
  const [fieldId, setFieldId] = useState<string>(initialProfile.suggestedFieldId);
  const [customProfession, setCustomProfession] = useState<string>(
    initialProfile.customProfession,
  );
  const [fieldQuery, setFieldQuery] = useState("");
  const [targetCompany, setTargetCompany] = useState("");

  // Step 2: Auto-loaded Personal Info from /bewerbung-scanner
  const [fullName, setFullName] = useState(initialProfile.fullName);
  const [email, setEmail] = useState(initialProfile.email);
  const [phone, setPhone] = useState(initialProfile.phone);
  const [location, setLocation] = useState(initialProfile.location);
  const [nationality, setNationality] = useState(initialProfile.nationality);
  const [dateOfBirth, setDateOfBirth] = useState(initialProfile.dateOfBirth);

  // Step 3: Portrait Photo (stays strictly local in browser)
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Step 4: 20 Templates + AI Enhancement State
  const [templateCategory, setTemplateCategory] = useState<
    "all" | DeckblattTemplateCategory
  >("all");
  const [autoSelectTemplate, setAutoSelectTemplate] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    getDeckblattField(initialProfile.suggestedFieldId).recommendedTemplates[0],
  );

  // Design content (defaults immediately, enhanced by AI on button click)
  const activeField = useMemo(() => getDeckblattField(fieldId), [fieldId]);
  const resolvedProfession =
    fieldId === "custom" ? customProfession.trim() : activeField.germanTitle;

  const [headline, setHeadline] = useState(() =>
    buildDefaultHeadline(
      initialProfile.suggestedFieldId === "custom"
        ? initialProfile.customProfession
        : getDeckblattField(initialProfile.suggestedFieldId).germanTitle,
      initialProfile.goal,
    ),
  );
  const [tagline, setTagline] = useState(
    initialProfile.goal === "ausbildung"
      ? "Motiviert, zuverlässig und bereit für einen starken Ausbildungsstart"
      : "Engagiert, strukturiert und bereit für neue berufliche Verantwortung",
  );
  const [highlights, setHighlights] = useState<string[]>([
    ...getDeckblattField(initialProfile.suggestedFieldId).defaultHighlights,
  ]);
  const [anlagen, setAnlagen] = useState<string[]>(() =>
    defaultAnlagenList(initialProfile.goal),
  );
  const [backdropDataUrl, setBackdropDataUrl] = useState<string | null>(null);

  // UI Status
  const [designing, setDesigning] = useState(false);
  const [designError, setDesignError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    done: boolean;
    image: boolean;
    copy: boolean;
  } | null>(null);
  const [previewPng, setPreviewPng] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [showTextTweaks, setShowTextTweaks] = useState(false);

  const selectedTemplate = useMemo(
    () => getDeckblattStudioTemplate(selectedTemplateId),
    [selectedTemplateId],
  );

  // Filter 48 German fields by query across AR/DE/EN/FR labels
  const filteredFieldsBySector = useMemo(() => {
    const q = fieldQuery.trim().toLowerCase();
    return DECKBLATT_SECTORS.map((sector) => {
      const items = DECKBLATT_FIELDS.filter((f) => {
        if (f.sectorId !== sector.id) return false;
        if (!q) return true;
        return (
          f.germanTitle.toLowerCase().includes(q) ||
          f.labels.ar.toLowerCase().includes(q) ||
          f.labels.de.toLowerCase().includes(q) ||
          f.labels.en.toLowerCase().includes(q) ||
          f.labels.fr.toLowerCase().includes(q) ||
          sector.labels[lang].toLowerCase().includes(q)
        );
      });
      return { sector, items };
    }).filter((group) => group.items.length > 0);
  }, [fieldQuery, lang]);

  const visibleTemplates = useMemo(() => {
    if (templateCategory === "all") return DECKBLATT_STUDIO_TEMPLATES;
    return DECKBLATT_STUDIO_TEMPLATES.filter(
      (tpl) => tpl.category === templateCategory,
    );
  }, [templateCategory]);

  // Keep headline & default highlights synced when user switches field or mode
  const handleFieldChange = (nextFieldId: string) => {
    setFieldId(nextFieldId);
    const nextField = getDeckblattField(nextFieldId);
    const nextProf =
      nextFieldId === "custom" ? customProfession.trim() : nextField.germanTitle;
    setHeadline(buildDefaultHeadline(nextProf, applicationMode));
    setHighlights([...nextField.defaultHighlights]);
    if (autoSelectTemplate) {
      setSelectedTemplateId(nextField.recommendedTemplates[0]);
    }
  };

  const handleModeChange = (nextMode: DeckblattApplicationMode) => {
    setApplicationMode(nextMode);
    setHeadline(buildDefaultHeadline(resolvedProfession, nextMode));
    setAnlagen(defaultAnlagenList(nextMode));
  };

  const handlePhotoSelect = async (file: File | null | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      const dataUrl = await readAndResizePortrait(file);
      setPhotoDataUrl(dataUrl);
    } catch (err) {
      const code = err instanceof Error ? err.message : "read_error";
      setPhotoError(
        code === "invalid_type"
          ? t("deckblattStudio.photoInvalidType")
          : code === "too_large"
            ? t("deckblattStudio.photoTooLarge")
            : t("deckblattStudio.photoReadError"),
      );
    }
  };

  const payload = useMemo<DeckblattStudioPayload>(
    () => ({
      template: selectedTemplate,
      fullName,
      profession: resolvedProfession,
      headline,
      tagline,
      targetCompany,
      email,
      phone,
      location,
      nationality,
      dateOfBirth,
      highlights,
      anlagen,
      photoDataUrl,
      backdropDataUrl,
    }),
    [
      selectedTemplate,
      fullName,
      resolvedProfession,
      headline,
      tagline,
      targetCompany,
      email,
      phone,
      location,
      nationality,
      dateOfBirth,
      highlights,
      anlagen,
      photoDataUrl,
      backdropDataUrl,
    ],
  );

  // Live WYSIWYG A4 preview renderer (debounced 100ms for smooth typing)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void renderDeckblattStudioPng(payload)
        .then((url) => {
          if (!cancelled) setPreviewPng(url);
        })
        .catch(() => {
          // Keep last valid preview if canvas temporarily busy.
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [payload]);

  const handleAiDesign = async () => {
    setDesignError(null);
    setDesigning(true);
    try {
      const res = await fetch("/api/dashboard/deckblatt/design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldId,
          customProfession,
          applicationMode,
          templateId: autoSelectTemplate ? "auto" : selectedTemplateId,
          targetCompany,
          skills: initialProfile.skills,
          useAiBackdrop: true,
        }),
      });
      if (!res.ok) {
        if (res.status === 429) {
          setDesignError(t("deckblattStudio.errorRateLimit"));
        } else {
          setDesignError(t("deckblattStudio.errorGeneric"));
        }
        return;
      }
      const data = (await res.json()) as {
        templateId: string;
        headline: string;
        tagline: string;
        highlights: string[];
        anlagen: string[];
        backdropDataUrl: string | null;
        aiEnhanced: { image: boolean; copy: boolean };
      };
      if (data.templateId) setSelectedTemplateId(data.templateId);
      if (data.headline) setHeadline(data.headline);
      if (data.tagline) setTagline(data.tagline);
      if (Array.isArray(data.highlights) && data.highlights.length > 0) {
        setHighlights(data.highlights.slice(0, 3));
      }
      if (Array.isArray(data.anlagen) && data.anlagen.length > 0) {
        setAnlagen(data.anlagen);
      }
      setBackdropDataUrl(data.backdropDataUrl ?? null);
      setAiStatus({
        done: true,
        image: Boolean(data.aiEnhanced?.image),
        copy: Boolean(data.aiEnhanced?.copy),
      });
    } catch {
      setDesignError(t("deckblattStudio.errorGeneric"));
    } finally {
      setDesigning(false);
    }
  };

  const safeFileSlug = (fullName.trim() || "Bewerbung")
    .replace(/[^a-zA-Z0-9ÄÖÜäöüß_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "Bewerbung";

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      const pdfBytes = await exportDeckblattStudioPdf(payload);
      const blob = new Blob([new Uint8Array(pdfBytes)], {
        type: "application/pdf",
      });
      triggerBlobDownload(blob, `Deckblatt_${safeFileSlug}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const dataUrl = previewPng || (await renderDeckblattStudioPng(payload));
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      triggerBlobDownload(blob, `Deckblatt_${safeFileSlug}.png`);
    } finally {
      setExportingPng(false);
    }
  };

  const categoryTabs: Array<{
    id: "all" | DeckblattTemplateCategory;
    label: string;
  }> = [
    { id: "all", label: t("deckblattStudio.catAll") },
    { id: "classic", label: t("deckblattStudio.catClassic") },
    { id: "modern", label: t("deckblattStudio.catModern") },
    { id: "executive", label: t("deckblattStudio.catExecutive") },
    { id: "creative", label: t("deckblattStudio.catCreative") },
    { id: "minimal", label: t("deckblattStudio.catMinimal") },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {/* Top Studio Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft/60 px-3 py-1 text-[11px] font-bold text-accent">
            <Sparkles size={12} aria-hidden="true" />
            {t("deckblattStudio.badge")}
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {t("deckblattStudio.title")}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            {t("deckblattStudio.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/cover-letter"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-xs font-bold text-ink-soft transition-colors hover:border-accent/40 hover:text-accent"
          >
            <FileText size={14} aria-hidden="true" />
            {t("nav.coverLetter")}
          </Link>
          <Link
            href="/bewerbung-scanner"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-xs font-bold text-ink-soft transition-colors hover:border-accent/40 hover:text-accent"
          >
            <UserCheck size={14} aria-hidden="true" />
            {t("deckblattStudio.openScannerProfile")}
          </Link>
        </div>
      </div>

      {/* Main Split Workspace: Controls (left) + Live A4 Preview (right) */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)]">
        {/* LEFT COLUMN — 4 Streamlined Steps */}
        <div className="space-y-5">
          {/* STEP 1: Field & Mode */}
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-white">
                1
              </span>
              <h2 className="text-base font-bold text-ink">
                {t("deckblattStudio.step1Title")}
              </h2>
            </div>

            {/* Ausbildung vs Arbeit toggle */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleModeChange("ausbildung")}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl border text-xs font-bold transition-all active:scale-[0.98] ${
                  applicationMode === "ausbildung"
                    ? "border-accent bg-accent text-white shadow-sm"
                    : "border-line bg-surface-2/50 text-ink-soft hover:border-accent/40"
                }`}
              >
                <GraduationCap size={15} aria-hidden="true" />
                {t("deckblattStudio.modeAusbildung")}
              </button>
              <button
                type="button"
                onClick={() => handleModeChange("arbeit")}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl border text-xs font-bold transition-all active:scale-[0.98] ${
                  applicationMode === "arbeit"
                    ? "border-accent bg-accent text-white shadow-sm"
                    : "border-line bg-surface-2/50 text-ink-soft hover:border-accent/40"
                }`}
              >
                <Briefcase size={15} aria-hidden="true" />
                {t("deckblattStudio.modeArbeit")}
              </button>
            </div>

            {/* Searchable Field Picker (All 48 German fields) */}
            <div className="mt-4 space-y-2.5">
              <label
                htmlFor="deckblatt-field-search"
                className="block text-xs font-bold text-ink-soft"
              >
                {t("deckblattStudio.fieldLabel")}
              </label>
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-faint"
                  aria-hidden="true"
                />
                <input
                  id="deckblatt-field-search"
                  type="search"
                  value={fieldQuery}
                  onChange={(e) => setFieldQuery(e.target.value)}
                  placeholder={t("deckblattStudio.fieldSearchPlaceholder")}
                  className="h-11 w-full rounded-2xl border border-line bg-surface-2/40 pe-4 ps-10 text-sm text-ink outline-none transition-colors focus:border-accent focus:bg-surface"
                />
              </div>

              <select
                aria-label={t("deckblattStudio.fieldLabel")}
                value={fieldId}
                onChange={(e) => handleFieldChange(e.target.value)}
                className="h-11 w-full rounded-2xl border border-line-strong bg-surface px-3.5 text-sm font-semibold text-ink outline-none transition-colors focus:border-accent"
              >
                {filteredFieldsBySector.map(({ sector, items }) => (
                  <optgroup key={sector.id} label={sector.labels[lang]}>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.labels[lang]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {fieldId === "custom" && (
                <input
                  type="text"
                  value={customProfession}
                  onChange={(e) => {
                    const next = e.target.value;
                    setCustomProfession(next);
                    setHeadline(buildDefaultHeadline(next, applicationMode));
                  }}
                  placeholder={t("deckblattStudio.customProfessionPlaceholder")}
                  className="h-11 w-full rounded-2xl border border-accent/50 bg-surface px-3.5 text-sm text-ink outline-none focus:border-accent"
                />
              )}
            </div>

            {/* Optional Target Company */}
            <div className="mt-3.5">
              <label
                htmlFor="deckblatt-target-company"
                className="mb-1.5 block text-xs font-bold text-ink-soft"
              >
                {t("deckblattStudio.targetCompanyLabel")}
              </label>
              <input
                id="deckblatt-target-company"
                type="text"
                value={targetCompany}
                onChange={(e) => setTargetCompany(e.target.value)}
                placeholder={t("deckblattStudio.targetCompanyPlaceholder")}
                className="h-11 w-full rounded-2xl border border-line bg-surface-2/40 px-3.5 text-sm text-ink outline-none transition-colors focus:border-accent focus:bg-surface"
              />
            </div>
          </section>

          {/* STEP 2: Auto-loaded Personal Details from /bewerbung-scanner */}
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-white">
                  2
                </span>
                <h2 className="text-base font-bold text-ink">
                  {t("deckblattStudio.step2Title")}
                </h2>
              </div>
              {initialProfile.hasScannerProfile ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft/50 px-2.5 py-1 text-[11px] font-bold text-success">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  {t("deckblattStudio.scannerSyncedBadge")}
                </span>
              ) : (
                <Link
                  href="/bewerbung-scanner"
                  className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft/50 px-2.5 py-1 text-[11px] font-bold text-warning hover:underline"
                >
                  {t("deckblattStudio.scannerMissingLink")}
                </Link>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.fullName")}
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Vorname Nachname"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.email")}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.phone")}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+212 6 00 00 00 00"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.location")}
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Casablanca / Berlin"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.dateOfBirth")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  placeholder="15.04.2001"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">
                  {t("deckblattStudio.nationality")}
                </label>
                <input
                  type="text"
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  placeholder="Marokkanisch"
                  className="h-10 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-sm text-ink outline-none focus:border-accent focus:bg-surface"
                />
              </div>
            </div>
          </section>

          {/* STEP 3: Portrait Upload (Local High-Res Composite) */}
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-white">
                3
              </span>
              <h2 className="text-base font-bold text-ink">
                {t("deckblattStudio.step3Title")}
              </h2>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                void handlePhotoSelect(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />

            {photoDataUrl ? (
              <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface-2/40 p-3.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoDataUrl}
                  alt={t("deckblattStudio.step3Title")}
                  className="h-20 w-20 rounded-2xl border border-line object-cover shadow-sm"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs font-bold text-success">
                    {t("deckblattStudio.photoReady")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-xs font-bold text-ink hover:border-accent/50 hover:text-accent"
                    >
                      <Upload size={13} aria-hidden="true" />
                      {t("deckblattStudio.photoReplace")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl(null)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-danger/30 bg-danger-soft/40 px-3.5 text-xs font-bold text-danger hover:bg-danger-soft"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      {t("deckblattStudio.photoRemove")}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handlePhotoSelect(e.dataTransfer.files?.[0]);
                }}
                className="mt-4 flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-2/30 px-4 py-7 text-center transition-colors hover:border-accent/60 hover:bg-accent-soft/20"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                  <ImageIcon size={22} aria-hidden="true" />
                </span>
                <span className="text-sm font-bold text-ink">
                  {t("deckblattStudio.photoUpload")}
                </span>
                <span className="text-xs text-muted">
                  {t("deckblattStudio.photoHint")}
                </span>
              </button>
            )}

            {photoError && (
              <p role="alert" className="mt-2 text-xs font-semibold text-danger">
                {photoError}
              </p>
            )}

            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-faint">
              <ShieldCheck size={13} className="shrink-0 text-success" aria-hidden="true" />
              <span>{t("deckblattStudio.photoPrivacyNote")}</span>
            </p>
          </section>

          {/* STEP 4: 20 Pro Templates + AI Design Trigger */}
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-white">
                  4
                </span>
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {t("deckblattStudio.step4Title")}
                  </h2>
                  <p className="text-xs text-muted">
                    {t("deckblattStudio.step4Subtitle")}
                  </p>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-surface-2/50 px-3 py-1.5 text-xs font-bold text-ink-soft">
                <input
                  type="checkbox"
                  checked={autoSelectTemplate}
                  onChange={(e) => setAutoSelectTemplate(e.target.checked)}
                  className="accent-accent"
                />
                <span>{t("deckblattStudio.autoPickTemplate")}</span>
              </label>
            </div>

            {/* Dedicated 2 Bespoke Templates for the Selected Sector */}
            {(() => {
              const sectorTemplates = getTemplatesForSector(activeField.sectorId);
              const activeSector = getDeckblattSector(activeField.sectorId);
              return (
                <div className="mt-4 rounded-2xl border border-accent/30 bg-accent-soft/25 p-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-ink">
                      <Sparkles size={13} className="text-accent" aria-hidden="true" />
                      {t("deckblattStudio.dedicatedForFieldTitle", {
                        sector: activeSector.labels[lang],
                      })}
                    </span>
                    <span className="rounded-full bg-accent px-2.5 py-0.5 text-[10px] font-bold text-white">
                      {t("deckblattStudio.dedicatedForFieldBadge")}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {sectorTemplates.map((tpl) => {
                      const isSelected = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setAutoSelectTemplate(false);
                            setSelectedTemplateId(tpl.id);
                          }}
                          className={`group relative flex items-center gap-3 rounded-2xl border p-2.5 text-start transition-all active:scale-[0.98] ${
                            isSelected
                              ? "border-accent bg-surface ring-2 ring-accent/40 shadow-sm"
                              : "border-line bg-surface/85 hover:border-accent/50"
                          }`}
                        >
                          <div className="w-16 shrink-0 sm:w-20">
                            <TemplateThumbnail tpl={tpl} active={isSelected} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-black/10"
                                style={{ backgroundColor: tpl.palette.primary }}
                              />
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-black/10"
                                style={{ backgroundColor: tpl.palette.accent }}
                              />
                              <span className="ms-1 text-[10px] font-bold text-faint">
                                #{tpl.number}
                              </span>
                            </div>
                            <p className="mt-1 truncate text-xs font-extrabold text-ink">
                              {tpl.name}
                            </p>
                            <p className="mt-0.5 truncate text-[10px] font-semibold text-muted">
                              {activeSector.labels[lang]}
                            </p>
                          </div>
                          {isSelected && (
                            <span className="absolute end-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow">
                              <Check size={11} strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Category filter pills for all 20 templates */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-muted">
                {t("deckblattStudio.allTemplatesLabel")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {categoryTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTemplateCategory(tab.id)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                      templateCategory === tab.id
                        ? "border-accent bg-accent text-white"
                        : "border-line bg-surface-2/50 text-ink-soft hover:border-accent/40"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 20 Built-In Professional Deckblatt Templates Grid */}
            <div
              className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5"
              role="radiogroup"
              aria-label={t("deckblattStudio.step4Title")}
            >
              {visibleTemplates.map((tpl) => {
                const isSelected = selectedTemplateId === tpl.id;
                const isSectorMatch = tpl.sectorId === activeField.sectorId;
                const tplSector = getDeckblattSector(tpl.sectorId);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setAutoSelectTemplate(false);
                      setSelectedTemplateId(tpl.id);
                    }}
                    className={`group relative flex flex-col rounded-2xl border p-1.5 text-start transition-all active:scale-[0.97] ${
                      isSelected
                        ? "border-accent bg-accent-soft/40 ring-2 ring-accent/35"
                        : isSectorMatch
                          ? "border-accent/45 bg-accent-soft/15 hover:border-accent"
                          : "border-line bg-surface-2/30 hover:border-accent/40"
                    }`}
                  >
                    <TemplateThumbnail tpl={tpl} active={isSelected} />
                    {isSelected && (
                      <span className="absolute end-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow">
                        <Check size={11} strokeWidth={3} />
                      </span>
                    )}
                    {isSectorMatch && !isSelected && (
                      <span className="absolute start-2.5 top-2.5 rounded-full bg-accent px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">
                        ★
                      </span>
                    )}
                    <span className="mt-1.5 truncate px-0.5 text-[10px] font-bold text-ink">
                      {tpl.number}. {tpl.name}
                    </span>
                    <span className="truncate px-0.5 text-[9px] text-faint">
                      {tplSector.labels[lang]}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Primary AI Design CTA */}
            <div className="mt-5">
              <button
                type="button"
                disabled={designing}
                aria-busy={designing}
                onClick={() => void handleAiDesign()}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-extrabold text-white shadow-[0_12px_28px_-10px_rgba(var(--glow-accent-rgb),0.65)] transition-all hover:bg-accent-deep active:scale-[0.985] disabled:cursor-wait disabled:opacity-70"
              >
                {designing ? (
                  <>
                    <Loader2 size={17} className="animate-spin" aria-hidden="true" />
                    <span>{t("deckblattStudio.designingButton")}</span>
                  </>
                ) : (
                  <>
                    <Wand2 size={17} aria-hidden="true" />
                    <span>{t("deckblattStudio.designButton")}</span>
                  </>
                )}
              </button>

              {designError && (
                <p role="alert" className="mt-2.5 text-xs font-semibold text-danger">
                  {designError}
                </p>
              )}

              {aiStatus?.done && !designError && (
                <p className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-success">
                  <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                  <span>{t("deckblattStudio.designReadyNote")}</span>
                </p>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN — Sticky Live A4 Preview + Instant PDF/PNG Export */}
        <div className="space-y-4 lg:sticky lg:top-20">
          <section className="rounded-3xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink">
                  {t("deckblattStudio.previewTitle")}
                </h2>
                <p className="text-[11px] text-muted">
                  #{selectedTemplate.number} · {selectedTemplate.name}
                </p>
              </div>
              {aiStatus?.done && (
                <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft/60 px-2.5 py-1 text-[10px] font-bold text-accent">
                  <Sparkles size={11} aria-hidden="true" />
                  {t("deckblattStudio.aiEnhancedBadge")}
                </span>
              )}
            </div>

            {/* A4 Sheet Frame (100% WYSIWYG matching exported PDF) */}
            <div className="relative mx-auto aspect-[210/297] w-full max-w-[460px] overflow-hidden rounded-2xl border border-line bg-white shadow-[0_20px_50px_-18px_rgba(15,23,42,0.35)]">
              {previewPng ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewPng}
                  alt={t("deckblattStudio.previewTitle")}
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="shimmer h-full w-full" />
              )}
              {designing && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-ink/45 backdrop-blur-[2px]">
                  <Loader2 size={28} className="animate-spin text-white" />
                  <span className="rounded-full bg-ink/80 px-4 py-1.5 text-xs font-bold text-white">
                    {t("deckblattStudio.designingOverlay")}
                  </span>
                </div>
              )}
            </div>

            {/* Export Action Buttons */}
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={exportingPdf || designing}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-ink px-4 text-xs font-extrabold text-surface transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
              >
                {exportingPdf ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                <span>{t("deckblattStudio.downloadPdf")}</span>
              </button>
              <button
                type="button"
                disabled={exportingPng || designing}
                onClick={() => void handleDownloadPng()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface px-4 text-xs font-bold text-ink transition-all hover:border-accent/50 hover:text-accent active:scale-[0.98] disabled:opacity-60"
              >
                {exportingPng ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ImageIcon size={14} />
                )}
                <span>{t("deckblattStudio.downloadPng")}</span>
              </button>
            </div>

            {/* Secondary actions: Regenerate + Quick German Text Tweaks */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowTextTweaks((v) => !v)}
                className="text-xs font-bold text-accent hover:underline"
              >
                {showTextTweaks
                  ? t("deckblattStudio.hideTextTweaks")
                  : t("deckblattStudio.editGermanText")}
              </button>
              <button
                type="button"
                disabled={designing}
                onClick={() => void handleAiDesign()}
                className="inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-ink disabled:opacity-50"
              >
                <RefreshCw size={12} />
                <span>{t("deckblattStudio.redesign")}</span>
              </button>
            </div>

            {showTextTweaks && (
              <div className="mt-3 space-y-2.5 border-t border-line pt-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">
                    {t("deckblattStudio.headlineLabel")}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    className="h-9 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">
                    {t("deckblattStudio.taglineLabel")}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    className="h-9 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">
                    {t("deckblattStudio.highlightsLabel")}
                  </label>
                  <div className="space-y-1.5">
                    {[0, 1, 2].map((idx) => (
                      <input
                        key={idx}
                        type="text"
                        dir="ltr"
                        value={highlights[idx] ?? ""}
                        onChange={(e) =>
                          setHighlights((prev) => {
                            const next = [...prev];
                            next[idx] = e.target.value;
                            return next;
                          })
                        }
                        className="h-9 w-full rounded-xl border border-line bg-surface-2/40 px-3 text-xs text-ink outline-none focus:border-accent"
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
