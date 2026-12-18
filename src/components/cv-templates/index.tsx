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
