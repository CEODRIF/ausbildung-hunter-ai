"use client";

/**
 * CV template selector — 6 curated professional designs.
 *
 * Each card renders the ACTUAL template renderer inside a measured A4 box
 * (ResizeObserver → clientWidth / 794, zero container-query clipping).
 *
 * Layout:
 *  - "large": compact 2-col mobile / 3-col desktop grid so all 6 designs fit
 *    cleanly without forcing the user to scroll down a huge wall of cards.
 *    Photo-first templates render with a crisp demo portrait so their circular
 *    or square photo frame is immediately visible.
 *  - "compact": 2-col / 3-col live thumbnails inside the Design tab rendering
 *    the user's own pre-loaded CV data.
 */
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useI18n } from "@/lib/i18n";
import { Icon } from "@/components/icon";
import type { CvDocument, CvTemplateId } from "@/lib/templates/cv";
import {
  CV_SHEET_WIDTH,
  CV_TEMPLATE_LIST,
  PHOTO_FIRST_CV_TEMPLATES,
  TEMPLATE_DESC_KEYS,
  TEMPLATE_NAME_KEYS,
  renderCvTemplate,
  type CvLabels,
} from "@/components/cv-templates";
import { DEMO_PORTRAIT_DATA_URL } from "@/components/cv-templates/demo-cv";

/** Thumbnail boxes: A4 ratio (794:1123), fixed size → deterministic scale. */
const THUMB_W = 132;
const THUMB_H = Math.round((THUMB_W * 1123) / 794); // 187
const THUMB_SCALE = THUMB_W / CV_SHEET_WIDTH;

function useA4FitScale(boxRef: RefObject<HTMLDivElement | null>): number | null {
  const [scale, setScale] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / CV_SHEET_WIDTH);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [boxRef]);
  return scale;
}

function LargeA4Preview({ node }: { node: ReactNode }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const scale = useA4FitScale(boxRef);
  return (
    <div
      ref={boxRef}
      className="pointer-events-none w-full overflow-hidden border-b border-line bg-surface-2/60"
      style={{ aspectRatio: "794 / 1123", direction: "ltr" }}
    >
      <div
        style={{
          width: CV_SHEET_WIDTH,
          transform: scale == null ? "scale(0)" : `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {node}
      </div>
    </div>
  );
}

export interface CvTemplateSelectorProps {
  cv: CvDocument;
  labels: CvLabels;
  selected: CvTemplateId;
  onSelect: (id: CvTemplateId) => void;
  /** Optional instant-open action when clicking "Use this template" on a large card. */
  onChooseAndContinue?: (id: CvTemplateId) => void;
  /** "compact" = dense grid (Design tab); "large" = 6-card gallery. */
  size?: "compact" | "large";
  showTitle?: boolean;
  previewCv?: CvDocument;
}

export function CvTemplateSelector({
  cv,
  labels,
  selected,
  onSelect,
  onChooseAndContinue,
  size = "compact",
  showTitle = true,
  previewCv,
}: CvTemplateSelectorProps) {
  const { t } = useI18n();
  const large = size === "large";
  const thumbH = large ? undefined : THUMB_H;
  const thumbScale = large ? undefined : THUMB_SCALE;
  const previewDoc = large && previewCv ? previewCv : cv;

  const previewDocWithPhoto = useMemo<CvDocument>(() => {
    if (previewDoc.personal.photo) return previewDoc;
    return {
      ...previewDoc,
      personal: {
        ...previewDoc.personal,
        photo: DEMO_PORTRAIT_DATA_URL,
      },
    };
  }, [previewDoc]);

  const thumbs = useMemo(
    () =>
      CV_TEMPLATE_LIST.map((id) => {
        const isPhotoFirst = PHOTO_FIRST_CV_TEMPLATES.has(id);
        const docForCard =
          large && previewCv && isPhotoFirst ? previewDocWithPhoto : previewDoc;
        return {
          id,
          isPhotoFirst,
          node: renderCvTemplate(id, docForCard, labels),
        };
      }),
    [large, previewCv, previewDoc, previewDocWithPhoto, labels],
  );

  return (
    <div>
      {showTitle && (
        <h3 className="mb-3 text-sm font-bold tracking-tight text-ink">
          {t("templates.templateSelectorTitle")}
        </h3>
      )}
      <div
        role="radiogroup"
        aria-label={t("templates.templateSelectorTitle")}
        className={
          large
            ? "grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3"
            : "grid grid-cols-2 gap-3 sm:grid-cols-3"
        }
      >
        {thumbs.map(({ id, isPhotoFirst, node }) => {
          const isSel = id === selected;
          return (
            <div
              key={id}
              className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-surface transition-all duration-200 ${
                isSel
                  ? "border-accent shadow-[0_0_0_2px_var(--accent),var(--shadow-float)]"
                  : "border-line shadow-[var(--shadow-card)] hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-[var(--shadow-float)]"
              }`}
            >
              {isPhotoFirst && (
                <span className="pointer-events-none absolute top-2 start-2 z-10 inline-flex items-center gap-1 rounded-full border border-line/80 bg-surface/95 px-2 py-0.5 text-[10px] font-bold text-ink shadow-xs backdrop-blur-xs">
                  <Icon name="user" size={10} />
                  {t("templates.templatePhotoBadge")}
                </span>
              )}
              {isSel && (
                <span className="pointer-events-none absolute top-2 end-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white shadow-md sm:h-7 sm:w-7">
                  <Icon name="check" size={13} strokeWidth={2.75} />
                </span>
              )}

              <button
                type="button"
                role="radio"
                aria-checked={isSel}
                onClick={() => {
                  onSelect(id);
                  if (large && onChooseAndContinue && isSel) {
                    onChooseAndContinue(id);
                  }
                }}
                className="flex flex-1 flex-col text-start focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
              >
                {large ? (
                  <LargeA4Preview node={node} />
                ) : (
                  <div
                    className="pointer-events-none w-full overflow-hidden border-b border-line bg-surface-2/60"
                    style={{ height: thumbH, direction: "ltr" }}
                  >
                    <div
                      className="mx-auto"
                      style={{
                        width: CV_SHEET_WIDTH,
                        transform: `scale(${thumbScale})`,
                        transformOrigin: "top center",
                      }}
                    >
                      {node}
                    </div>
                  </div>
                )}
                <div className={`w-full bg-surface ${large ? "px-3 py-2.5 sm:px-4 sm:py-3" : "px-3 py-2.5"}`}>
                  <div className="flex items-center justify-between gap-1.5">
                    <div
                      className={
                        large
                          ? "truncate text-xs font-bold text-ink sm:text-sm"
                          : "truncate text-[12px] font-bold text-ink"
                      }
                    >
                      {t(TEMPLATE_NAME_KEYS[id])}
                    </div>
                    {isSel && (
                      <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent">
                        ✓
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-1 line-clamp-2 leading-4 text-muted ${
                      large ? "text-[11px] sm:text-xs" : "text-[10.5px]"
                    }`}
                  >
                    {t(TEMPLATE_DESC_KEYS[id])}
                  </div>
                </div>
              </button>

              {large && onChooseAndContinue && (
                <div className="border-t border-line/70 bg-surface-2/40 px-2.5 py-2 sm:px-3.5">
                  <button
                    type="button"
                    onClick={() => onChooseAndContinue(id)}
                    className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-all sm:py-2 sm:text-xs ${
                      isSel
                        ? "bg-accent text-white shadow-xs hover:bg-accent-deep"
                        : "bg-surface text-ink border border-line hover:border-accent/50 hover:text-accent"
                    }`}
                  >
                    <span>{t("templates.useTemplateCta")}</span>
                    <Icon name="arrowRight" size={12} className="rtl:rotate-180" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
