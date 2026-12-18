/**
 * CV template registry — 6 curated professional designs.
 *
 * One data model (CvDocument), six presentations. `renderCvTemplate` picks
 * the renderer by `cv.templateId` (legacy IDs map automatically onto their
 * closest new design so stored documents never break). Both the live preview
 * and the print-to-PDF portal call this, so the exported PDF always matches.
 */
import type { ReactNode } from "react";
import type { CvDocument, CvTemplateId } from "@/lib/templates/cv";
import {
  CV_TEMPLATE_IDS,
  PHOTO_FIRST_CV_TEMPLATES,
  resolveCvTemplateId,
} from "@/lib/templates/cv";
import type { CvLabels, TemplateProps } from "./shared";
import {
  BandPhotoTemplate,
  BandSerifTemplate,
  ClassicSerifTemplate,
  ExecutiveSlateTemplate,
  MintModernTemplate,
  NavyPhotoTemplate,
} from "./new-templates";

export const CV_TEMPLATE_LIST = CV_TEMPLATE_IDS;
export { PHOTO_FIRST_CV_TEMPLATES };
export type { CvLabels, TemplateProps };
export { resolveCvTemplateId, type CvTemplateId };
export { CV_SHEET_WIDTH, CV_SHEET_MIN_HEIGHT } from "./shared";

import type { Language } from "@/lib/i18n/meta";

/** i18n key of each template's display name. */
export const TEMPLATE_NAME_KEYS: Record<CvTemplateId, string> = {
  "classic-serif": "templates.templateClassicSerif",
  "executive-slate": "templates.templateExecutiveSlate",
  "band-serif": "templates.templateBandSerif",
  "navy-photo": "templates.templateNavyPhoto",
  "band-photo": "templates.templateBandPhoto",
  "mint-modern": "templates.templateMintModern",
};

/** i18n key of each template's short description. */
export const TEMPLATE_DESC_KEYS: Record<CvTemplateId, string> = {
  "classic-serif": "templates.templateClassicSerifDesc",
  "executive-slate": "templates.templateExecutiveSlateDesc",
  "band-serif": "templates.templateBandSerifDesc",
  "navy-photo": "templates.templateNavyPhotoDesc",
  "band-photo": "templates.templateBandPhotoDesc",
  "mint-modern": "templates.templateMintModernDesc",
};

const TEMPLATE_FALLBACK_COPY: Record<
  Language,
  {
    names: Record<CvTemplateId, string>;
    descs: Record<CvTemplateId, string>;
    photoBadge: string;
    useTemplateCta: string;
  }
> = {
  de: {
    names: {
      "classic-serif": "Klassisch Serif",
      "executive-slate": "Executive Blau",
      "band-serif": "Struktur-Band",
      "navy-photo": "Navy mit Foto",
      "band-photo": "Modern mit Foto",
      "mint-modern": "Mint Modern",
    },
    descs: {
      "classic-serif": "Zentrierter Editorial-Kopf, klare Linien und zweispaltige Listen.",
      "executive-slate": "Stahlblaue Akzente, kursive Firmennamen und dreispaltige Sprachen.",
      "band-serif": "Klassische Serif-Typografie mit grauen Abschnitts-Balken.",
      "navy-photo": "Rundes Bewerbungsfoto links, Marineblau und 3-Spalten-Zeitleiste.",
      "band-photo": "Rundes Foto rechts, klare Abschnitts-Balken und 3-Spalten-Skills.",
      "mint-modern": "Quadratisches Foto rechts, mintgrüne Icons und geteilter Fußbereich.",
    },
    photoBadge: "Mit Foto",
    useTemplateCta: "Dieses Template nutzen",
  },
  en: {
    names: {
      "classic-serif": "Classic Serif",
      "executive-slate": "Executive Slate",
      "band-serif": "Structured Band",
      "navy-photo": "Navy Photo",
      "band-photo": "Modern Band Photo",
      "mint-modern": "Mint Modern",
    },
    descs: {
      "classic-serif": "Centered editorial serif header, crisp dividers, and two-column lists.",
      "executive-slate": "Steel-blue accents, italic company titles, and three-column languages.",
      "band-serif": "Classic serif typography paired with soft grey section bands.",
      "navy-photo": "Circular portrait on the left, navy accents, and 3-column timeline.",
      "band-photo": "Circular portrait on the right, section bands, and 3-column skills.",
      "mint-modern": "Square portrait on the right, mint icons, and split bottom columns.",
    },
    photoBadge: "With photo",
    useTemplateCta: "Use this template",
  },
  fr: {
    names: {
      "classic-serif": "Classique Serif",
      "executive-slate": "Executive Ardoise",
      "band-serif": "Bandes Structurées",
      "navy-photo": "Marine avec Photo",
      "band-photo": "Moderne avec Photo",
      "mint-modern": "Menthe Moderne",
    },
    descs: {
      "classic-serif": "En-tête éditorial centré en serif, lignes nettes et listes sur deux colonnes.",
      "executive-slate": "Accents bleu acier, noms d'entreprises en italique et langues sur 3 colonnes.",
      "band-serif": "Typographie serif classique avec bandeaux gris par section.",
      "navy-photo": "Portrait circulaire à gauche, accents bleu marine et chronologie 3 colonnes.",
      "band-photo": "Portrait circulaire à droite, bandeaux de section et compétences sur 3 colonnes.",
      "mint-modern": "Portrait carré à droite, icônes menthe et pied de page scindé.",
    },
    photoBadge: "Avec photo",
    useTemplateCta: "Choisir ce modèle",
  },
  ar: {
    names: {
      "classic-serif": "كلاسيكي تحريري",
      "executive-slate": "تنفيذي أزرق",
      "band-serif": "عناوين شريطية",
      "navy-photo": "كحلي مع صورة دائرية",
      "band-photo": "عصري مع صورة دائرية",
      "mint-modern": "حديث بلمسة خضراء",
    },
    descs: {
      "classic-serif": "ترويسة وسطية أنيقة بخط Serif وخطوط فاصلة واضحة وقوائم بعمودين.",
      "executive-slate": "عناوين زرقاء فولاذية أنيقة مع عرض اللغات في 3 أعمدة.",
      "band-serif": "تصميم Serif منظم مع أشرطة رمادية ناعمة لكل قسم.",
      "navy-photo": "صورة شخصية دائرية على اليسار مع خط زمني من 3 أعمدة.",
      "band-photo": "صورة شخصية دائرية على اليمين وأشرطة عناوين و3 أعمدة للمهارات.",
      "mint-modern": "صورة مربعة على اليمين مع أيقونات وفواصل خضراء عصرية.",
    },
    photoBadge: "مع صورة",
    useTemplateCta: "اختيار هذا القالب",
  },
};

export function resolveTemplateName(
  t: (path: string) => string,
  lang: Language,
  id: CvTemplateId,
): string {
  const key = TEMPLATE_NAME_KEYS[id];
  const translated = t(key);
  return translated && translated !== key
    ? translated
    : TEMPLATE_FALLBACK_COPY[lang]?.names[id] ?? TEMPLATE_FALLBACK_COPY.de.names[id];
}

export function resolveTemplateDesc(
  t: (path: string) => string,
  lang: Language,
  id: CvTemplateId,
): string {
  const key = TEMPLATE_DESC_KEYS[id];
  const translated = t(key);
  return translated && translated !== key
    ? translated
    : TEMPLATE_FALLBACK_COPY[lang]?.descs[id] ?? TEMPLATE_FALLBACK_COPY.de.descs[id];
}

export function resolveTemplateUiCopy(
  t: (path: string) => string,
  lang: Language,
  field: "photoBadge" | "useTemplateCta",
): string {
  const key = field === "photoBadge" ? "templates.templatePhotoBadge" : "templates.useTemplateCta";
  const translated = t(key);
  return translated && translated !== key
    ? translated
    : TEMPLATE_FALLBACK_COPY[lang]?.[field] ?? TEMPLATE_FALLBACK_COPY.de[field];
}

const RENDERERS: Record<CvTemplateId, (p: TemplateProps) => ReactNode> = {
  "classic-serif": ClassicSerifTemplate,
  "executive-slate": ExecutiveSlateTemplate,
  "band-serif": BandSerifTemplate,
  "navy-photo": NavyPhotoTemplate,
  "band-photo": BandPhotoTemplate,
  "mint-modern": MintModernTemplate,
};

export function renderCvTemplate(
  templateId: CvTemplateId | null | undefined,
  cv: CvDocument,
  labels: CvLabels,
): ReactNode {
  const id = resolveCvTemplateId(templateId ?? cv.templateId);
  const Render = RENDERERS[id];
  return <Render cv={cv} labels={labels} />;
}

export {
  BandPhotoTemplate,
  BandSerifTemplate,
  ClassicSerifTemplate,
  ExecutiveSlateTemplate,
  MintModernTemplate,
  NavyPhotoTemplate,
};
