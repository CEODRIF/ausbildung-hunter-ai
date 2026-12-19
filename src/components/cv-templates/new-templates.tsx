/**
 * Six bespoke, print-accurate CV template renderers for `/dashboard/templates`.
 *
 * Every template consumes the single `CvDocument` model + `CvLabels`, respects
 * user customization overrides via `applyTemplateIdentity` / `resolveTemplateColors`,
 * and renders byte-for-byte identically in the live preview and PDF export portal.
 *
 * Photo support:
 *  - Photo-first templates (`navy-photo`, `band-photo`, `mint-modern`) always
 *    display the signature portrait slot (circular-left, circular-right, or
 *    square-right). When the user has not uploaded a photo yet, a subtle
 *    on-screen placeholder (`cv-photo-placeholder`, hidden in `@media print`)
 *    shows exactly where their portrait will appear.
 *  - Classic text-first templates (`classic-serif`, `executive-slate`,
 *    `band-serif`) match their clean header layout when no photo is set, and
 *    gracefully render the user's photo in the top-right corner whenever one
 *    is uploaded so switching templates never hides a user's photo.
 */
import { Fragment, type CSSProperties, type ReactNode } from "react";
import type {
  CvCertificate,
  CvDocument,
  CvEducation,
  CvExperience,
  CvLanguage,
  CvProject,
} from "@/lib/templates/cv";
import {
  certificateVisible,
  educationVisible,
  experienceVisible,
  languageVisible,
  projectVisible,
} from "@/lib/templates/cv";
import {
  cvFontStack,
  defaultCvCustomization,
  photoAspect,
  photoRadius,
  type CvCustomizationSettings,
  type CvPhotoShape,
  type CvSectionKey,
} from "@/lib/templates/cv-customization";
import {
  applyTemplateIdentity,
  buildOtherText,
  formatDates,
  hrefFrom,
  resolveTemplateColors,
  sheetStyle,
  type TemplateIdentity,
  type TemplateProps,
} from "./shared";

// ---------------------------------------------------------------------------
// Shared inline SVG icons (crisp in HTML preview AND browser PDF print)
// ---------------------------------------------------------------------------

type ContactIconKind = "pin" | "mail" | "phone" | "linkedin" | "globe";

function ContactSvg({
  kind,
  size = 11,
  color = "currentColor",
}: {
  kind: ContactIconKind;
  size?: number;
  color?: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    style: { display: "block", flexShrink: 0 } as CSSProperties,
  };
  switch (kind) {
    case "pin":
      return (
        <svg {...common} fill={color} stroke="none">
          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
        </svg>
      );
    case "mail":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" fill={color} stroke="none" />
          <path d="M4 7l8 6 8-6" stroke="#ffffff" strokeWidth="2.1" fill="none" />
        </svg>
      );
    case "phone":
      return (
        <svg {...common} fill={color} stroke="none">
          <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z" />
        </svg>
      );
    case "linkedin":
      return (
        <svg {...common} fill={color} stroke="none">
          <rect x="2" y="2" width="20" height="20" rx="3.5" />
          <path
            d="M7.5 10v7M7.5 7.2v.1M11.5 17v-4.2c0-1.6 1.1-2.6 2.5-2.6 1.3 0 2 .9 2 2.5V17M11.5 10v7"
            stroke="#ffffff"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      );
    case "globe":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      );
  }
}

interface TypedContact {
  kind: ContactIconKind;
  text: string;
  href?: string;
}

function getTypedContacts(cv: CvDocument): TypedContact[] {
  const { personal } = cv;
  const out: TypedContact[] = [];
  if (personal.location.trim()) out.push({ kind: "pin", text: personal.location.trim() });
  if (personal.email.trim()) out.push({ kind: "mail", text: personal.email.trim() });
  if (personal.phone.trim()) out.push({ kind: "phone", text: personal.phone.trim() });
  if (personal.linkedin.trim()) {
    out.push({
      kind: "linkedin",
      text: personal.linkedin.trim(),
      href: hrefFrom(personal.linkedin.trim()),
    });
  }
  if (personal.website.trim()) {
    out.push({
      kind: "globe",
      text: personal.website.trim(),
      href: hrefFrom(personal.website.trim()),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shared Portrait Frame (supports real photo + print-hidden screen placeholder)
// ---------------------------------------------------------------------------

function PortraitSlot({
  cv,
  s,
  defaultShape,
  defaultSize,
  accentBorder,
  showPlaceholder,
  documentTitle,
}: {
  cv: CvDocument;
  s: CvCustomizationSettings;
  defaultShape: CvPhotoShape;
  defaultSize: number;
  accentBorder: string;
  showPlaceholder: boolean;
  documentTitle: string;
}) {
  const photo = cv.personal.photo;
  const d = defaultCvCustomization();
  const shape = s.photo.shape !== d.photo.shape ? s.photo.shape : defaultShape;
  const width = s.photo.size !== d.photo.size ? s.photo.size : defaultSize;
  const height = Math.round(width * photoAspect(shape));
  const radius = photoRadius(shape);

  if (photo) {
    return (
      <div
        style={{
          width,
          height,
          borderRadius: radius,
          overflow: "hidden",
          flexShrink: 0,
          border: `2px solid ${accentBorder}`,
          boxShadow: "0 6px 18px rgba(15, 23, 42, 0.12)",
          backgroundColor: "#f3f4f6",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo}
          alt={cv.personal.fullName.trim() || documentTitle}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: `${s.photo.posX}% ${s.photo.posY}%`,
            transform: s.photo.zoom === 1 ? undefined : `scale(${s.photo.zoom})`,
            transformOrigin: `${s.photo.posX}% ${s.photo.posY}%`,
            display: "block",
          }}
        />
      </div>
    );
  }

  if (!showPlaceholder) return null;

  return (
    <div
      data-cv-photo-placeholder="true"
      className="print:hidden"
      style={{
        width,
        height,
        borderRadius: radius,
        flexShrink: 0,
        border: `1.5px dashed ${accentBorder}`,
        backgroundColor: "#f1f5f9",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        color: "#64748b",
      }}
    >
      <svg
        width={Math.round(width * 0.42)}
        height={Math.round(width * 0.42)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 19.5c1.5-3.4 4.2-5 7-5s5.5 1.6 7 5" />
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared data extraction + link helper
// ---------------------------------------------------------------------------

function extractFiltered(cv: CvDocument) {
  return {
    summary: cv.summary.trim(),
    education: cv.education.filter(educationVisible),
    experience: cv.experience.filter(experienceVisible),
    languages: cv.languages.filter(languageVisible),
    certificates: cv.certificates.filter(certificateVisible),
    projects: cv.projects.filter(projectVisible),
    skills: cv.skills.filter((x) => x.trim().length > 0),
    interests: cv.interests.filter((x) => x.trim().length > 0),
    otherText: buildOtherText(cv),
    contacts: getTypedContacts(cv),
  };
}

function ContactAnchor({
  item,
  color,
  linkColor,
  underline,
}: {
  item: TypedContact;
  color: string;
  linkColor: string;
  underline: boolean;
}) {
  if (!item.href) {
    return <span style={{ color }}>{item.text}</span>;
  }
  return (
    <a
      href={item.href}
      target="_blank"
      rel="noreferrer"
      style={{
        color: linkColor,
        textDecoration: underline ? "underline" : "none",
      }}
    >
      {item.text}
    </a>
  );
}

function renderProjectsStandard(
  projects: CvProject[],
  base: number,
  primary: string,
  meta: string,
  accent: string,
) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {projects.map((p) => (
        <div key={p.id} className="cv-entry">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div style={{ fontSize: base + 0.5, fontWeight: 700, color: primary }}>
              {p.name}
              {p.role.trim() ? (
                <span style={{ fontWeight: 400, fontStyle: "italic", color: accent }}>
                  {" — "}
                  {p.role.trim()}
                </span>
              ) : null}
            </div>
            {p.date.trim() ? (
              <div style={{ fontSize: base - 0.5, color: meta, whiteSpace: "nowrap" }}>
                {p.date.trim()}
              </div>
            ) : null}
          </div>
          {p.description.trim() ? (
            <p style={{ margin: "2px 0 0", fontSize: base, color: primary }}>
              {p.description.trim()}
            </p>
          ) : null}
          {p.technologies.trim() ? (
            <div style={{ marginTop: 2, fontSize: base - 1, color: meta }}>
              {p.technologies.trim()}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function renderBullets(
  items: string[],
  base: number,
  color: string,
  bulletColor: string,
  gap = 2,
) {
  const clean = items.map((x) => x.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  return (
    <ul
      style={{
        margin: "4px 0 0",
        padding: 0,
        listStyle: "none",
        display: "flex",
        flexDirection: "column",
        gap,
      }}
    >
      {clean.map((line, i) => (
        <li
          key={i}
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            fontSize: base,
            color,
          }}
        >
          <span style={{ color: bulletColor, fontWeight: 700, flexShrink: 0 }}>•</span>
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

function getBulletsFromExp(exp: CvExperience): string[] {
  return [...exp.responsibilities, ...exp.achievements]
    .map((x) => x.trim())
    .filter(Boolean);
}

function formatCertLine(c: CvCertificate): string {
  const parts = [c.name.trim(), c.issuer.trim(), c.date.trim()].filter(Boolean);
  return parts.join(" — ");
}

function renderTwoColBullets(
  items: string[],
  base: number,
  color: string,
  bulletColor: string,
  cols: 2 | 3 = 2,
) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        columnGap: 20,
        rowGap: 4,
      }}
    >
      {items.map((item, i) => (
        <div
          key={i}
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            fontSize: base,
            color,
          }}
        >
          <span style={{ color: bulletColor, fontWeight: 700, flexShrink: 0 }}>•</span>
          <span>{item}</span>
        </div>
      ))}
    </div>
  );
}

// ===========================================================================
// 1 · CLASSIC SERIF (`classic-serif`) — Centered Serif Editorial (Emily Carter)
// ===========================================================================

const CLASSIC_SERIF_ID: TemplateIdentity = {
  accent: "#111111",
  title: "#222222",
  body: "#1b1b1b",
  meta: "#3f3f46",
  bullet: "#111111",
  link: "#1b1b1b",
  font: "serif-classic",
  baseSize: 10.5,
  fullNameSize: 24,
  sectionHeadingSize: 11.5,
  entryHeaderSize: 11,
  titleSize: 13.5,
  contactSize: 10,
  lineHeight: 1.42,
  spaceBetween: 10,
  leftRightMarginMm: 16,
  topBottomMarginMm: 14,
  sectionSpacing: 14,
};

export function ClassicSerifTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, CLASSIC_SERIF_ID);
  const c = resolveTemplateColors(raw, CLASSIC_SERIF_ID);
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);
  const hasPhoto = Boolean(cv.personal.photo);

  function Heading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 6px",
          paddingBottom: 3,
          borderBottom: `1.5px solid ${c.divider}`,
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 700,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          color: c.heading,
        }}
      >
        {title}
      </h2>
    );
  }

  function renderSection(key: CvSectionKey): ReactNode {
    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.summary} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div key={exp.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div>
                        <div style={{ fontSize: s.typography.entryHeaderSize, fontWeight: 700, color: c.primary }}>
                          {exp.jobTitle}
                        </div>
                        {exp.company.trim() ? (
                          <div style={{ fontSize: base, fontStyle: "italic", color: c.title }}>
                            {exp.company.trim()}
                          </div>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {exp.location.trim() ? <div>{exp.location.trim()}</div> : null}
                      </div>
                    </div>
                    {renderBullets(getBulletsFromExp(exp), base, c.primary, c.accent)}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.education.map((edu) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div key={edu.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div>
                        <div style={{ fontSize: s.typography.entryHeaderSize, fontWeight: 700, color: c.primary }}>
                          {edu.degree}
                        </div>
                        {edu.institution.trim() ? (
                          <div style={{ fontSize: base, fontStyle: "italic", color: c.title }}>
                            {edu.institution.trim()}
                          </div>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {edu.location.trim() ? <div>{edu.location.trim()}</div> : null}
                      </div>
                    </div>
                    {edu.description.trim() ? (
                      <p style={{ margin: "3px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.skills} />
            {renderTwoColBullets(data.skills, base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.certificates} />
            {renderTwoColBullets(
              data.certificates.map(formatCertLine),
              base,
              c.primary,
              c.accent,
              2,
            )}
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.languages} />
            {renderTwoColBullets(
              data.languages.map((l) =>
                l.level.trim() ? `${l.language.trim()} (${l.level.trim()})` : l.language.trim(),
              ),
              base,
              c.primary,
              c.accent,
              2,
            )}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, c.title)}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="classic-serif"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header
        style={{
          position: "relative",
          textAlign: "center",
          paddingRight: hasPhoto ? 132 : 0,
          paddingLeft: hasPhoto ? 132 : 0,
          minHeight: hasPhoto ? 148 : undefined,
          display: hasPhoto ? "flex" : undefined,
          flexDirection: hasPhoto ? "column" : undefined,
          justifyContent: hasPhoto ? "center" : undefined,
          marginBottom: 8,
        }}
      >
        {hasPhoto ? (
          <div style={{ position: "absolute", top: 0, right: 0 }}>
            <PortraitSlot
              cv={cv}
              s={s}
              defaultShape="rounded-portrait"
              defaultSize={114}
              accentBorder="#d4d4d8"
              showPlaceholder={false}
              documentTitle={labels.documentTitle}
            />
          </div>
        ) : null}
        {cv.personal.fullName.trim() ? (
          <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 700, color: c.heading, lineHeight: 1.15 }}>
            {cv.personal.fullName.trim()}
          </h1>
        ) : null}
        {cv.personal.professionalTitle.trim() ? (
          <div style={{ marginTop: 3, fontSize: s.header.titleSize, fontStyle: "italic", color: c.title }}>
            {cv.personal.professionalTitle.trim()}
          </div>
        ) : null}
        {data.contacts.length > 0 ? (
          <div
            style={{
              marginTop: 8,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              alignItems: "center",
              gap: "6px 16px",
              fontSize: s.header.contactSize,
              color: c.primary,
            }}
          >
            {data.contacts.map((item, idx) => (
              <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <ContactSvg kind={item.kind} size={11} color={c.heading} />
                <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
              </span>
            ))}
          </div>
        ) : null}
        {data.otherText ? (
          <div style={{ marginTop: 4, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
            {data.otherText}
          </div>
        ) : null}
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}

// ===========================================================================
// 2 · EXECUTIVE SLATE (`executive-slate`) — Steel-Slate Sans (Daniel Mercer)
// ===========================================================================

const EXECUTIVE_SLATE_ID: TemplateIdentity = {
  accent: "#2C5270",
  title: "#2C5270",
  body: "#1f2937",
  meta: "#4b5563",
  bullet: "#2C5270",
  link: "#2C5270",
  font: "sans-modern",
  baseSize: 10,
  fullNameSize: 25,
  sectionHeadingSize: 12.5,
  entryHeaderSize: 10.5,
  titleSize: 13.5,
  contactSize: 9.8,
  lineHeight: 1.44,
  spaceBetween: 10,
  leftRightMarginMm: 16,
  topBottomMarginMm: 14,
  sectionSpacing: 14,
};

export function ExecutiveSlateTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, EXECUTIVE_SLATE_ID);
  const c = resolveTemplateColors(raw, EXECUTIVE_SLATE_ID);
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);

  function Heading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 7px",
          paddingBottom: 3,
          borderBottom: `1.5px solid ${c.divider}`,
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 700,
          color: c.heading,
        }}
      >
        {title}
      </h2>
    );
  }

  function renderSection(key: CvSectionKey): ReactNode {
    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.summary} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div key={exp.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{exp.jobTitle}</span>
                        {exp.company.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.title }}>
                            {", "}
                            {exp.company.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {exp.location.trim() ? <div>{exp.location.trim()}</div> : null}
                      </div>
                    </div>
                    {renderBullets(getBulletsFromExp(exp), base, c.primary, c.accent)}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.education.map((edu) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div key={edu.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{edu.degree}</span>
                        {edu.institution.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.title }}>
                            {", "}
                            {edu.institution.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {edu.location.trim() ? <div>{edu.location.trim()}</div> : null}
                      </div>
                    </div>
                    {edu.description.trim() ? (
                      <p style={{ margin: "3px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.skills} />
            {renderTwoColBullets(data.skills, base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.languages} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {data.languages.map((l: CvLanguage) => (
                <div key={l.id}>
                  <div style={{ fontSize: base, fontWeight: 700, color: c.primary }}>{l.language.trim()}</div>
                  {l.level.trim() ? (
                    <div style={{ fontSize: base - 0.5, color: c.secondary }}>{l.level.trim()}</div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.certificates} />
            {renderTwoColBullets(data.certificates.map(formatCertLine), base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, c.title)}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="executive-slate"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 18 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {cv.personal.fullName.trim() ? (
            <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 700, color: c.heading, lineHeight: 1.15 }}>
              {cv.personal.fullName.trim()}
            </h1>
          ) : null}
          {cv.personal.professionalTitle.trim() ? (
            <div style={{ marginTop: 3, fontSize: s.header.titleSize, fontWeight: 500, color: c.primary }}>
              {cv.personal.professionalTitle.trim()}
            </div>
          ) : null}
          {data.contacts.length > 0 ? (
            <div
              style={{
                marginTop: 10,
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "6px 18px",
                fontSize: s.header.contactSize,
                color: c.primary,
              }}
            >
              {data.contacts.map((item, idx) => (
                <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <ContactSvg kind={item.kind} size={11} color={c.heading} />
                  <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
                </span>
              ))}
            </div>
          ) : null}
          {data.otherText ? (
            <div style={{ marginTop: 5, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
              {data.otherText}
            </div>
          ) : null}
        </div>
        <PortraitSlot
          cv={cv}
          s={s}
          defaultShape="rounded-portrait"
          defaultSize={116}
          accentBorder="#cbd5e1"
          showPlaceholder={false}
          documentTitle={labels.documentTitle}
        />
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}

// ===========================================================================
// 3 · STRUCTURED BAND SERIF (`band-serif`) — Gray Band Serif (Anna Field)
// ===========================================================================

const BAND_SERIF_ID: TemplateIdentity = {
  accent: "#111111",
  title: "#27272a",
  body: "#1b1b1b",
  meta: "#3f3f46",
  bullet: "#111111",
  link: "#1b1b1b",
  font: "serif-classic",
  baseSize: 10.5,
  fullNameSize: 26,
  sectionHeadingSize: 11.5,
  entryHeaderSize: 11,
  titleSize: 15,
  contactSize: 10,
  lineHeight: 1.44,
  spaceBetween: 10,
  leftRightMarginMm: 16,
  topBottomMarginMm: 14,
  sectionSpacing: 14,
};

export function BandSerifTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, BAND_SERIF_ID);
  const c = resolveTemplateColors(raw, BAND_SERIF_ID);
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);

  function BandHeading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 8px",
          padding: "4px 10px",
          backgroundColor: "#efefef",
          textAlign: "center",
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 700,
          color: c.heading,
        }}
      >
        {title}
      </h2>
    );
  }

  function renderSection(key: CvSectionKey): ReactNode {
    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.summary} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div key={exp.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{exp.jobTitle}</span>
                        {exp.company.trim() ? `, ${exp.company.trim()}` : ""}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {exp.location.trim() ? <div>{exp.location.trim()}</div> : null}
                      </div>
                    </div>
                    {renderBullets(getBulletsFromExp(exp), base, c.primary, c.accent)}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.education.map((edu) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div key={edu.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{edu.degree}</span>
                        {edu.institution.trim() ? `, ${edu.institution.trim()}` : ""}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {edu.location.trim() ? <div>{edu.location.trim()}</div> : null}
                      </div>
                    </div>
                    {edu.description.trim() ? (
                      <p style={{ margin: "3px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.skills} />
            {renderTwoColBullets(data.skills, base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.languages} />
            {renderTwoColBullets(
              data.languages.map((l) =>
                l.level.trim() ? `${l.language.trim()} — ${l.level.trim()}` : l.language.trim(),
              ),
              base,
              c.primary,
              c.accent,
              2,
            )}
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.certificates} />
            {renderTwoColBullets(data.certificates.map(formatCertLine), base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, c.title)}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="band-serif"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 18 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {cv.personal.fullName.trim() ? (
            <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 700, color: c.heading, lineHeight: 1.12 }}>
              {cv.personal.fullName.trim()}
            </h1>
          ) : null}
          {cv.personal.professionalTitle.trim() ? (
            <div style={{ marginTop: 4, fontSize: s.header.titleSize, color: c.title }}>
              {cv.personal.professionalTitle.trim()}
            </div>
          ) : null}
          {data.contacts.length > 0 ? (
            <div
              style={{
                marginTop: 10,
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                columnGap: 24,
                rowGap: 5,
                fontSize: s.header.contactSize,
                color: c.primary,
              }}
            >
              {data.contacts.map((item, idx) => (
                <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <ContactSvg kind={item.kind} size={11} color={c.heading} />
                  <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
                </span>
              ))}
            </div>
          ) : null}
          {data.otherText ? (
            <div style={{ marginTop: 6, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
              {data.otherText}
            </div>
          ) : null}
        </div>
        <PortraitSlot
          cv={cv}
          s={s}
          defaultShape="rounded-portrait"
          defaultSize={116}
          accentBorder="#d4d4d8"
          showPlaceholder={false}
          documentTitle={labels.documentTitle}
        />
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}

// ===========================================================================
// 4 · NAVY EXECUTIVE PHOTO (`navy-photo`) — Circle Left + 3-Col Timeline (Nandita Rao)
// ===========================================================================

const NAVY_PHOTO_ID: TemplateIdentity = {
  accent: "#1B3B6F",
  title: "#1B3B6F",
  body: "#1f2937",
  meta: "#374151",
  bullet: "#1B3B6F",
  link: "#1B3B6F",
  font: "sans-modern",
  baseSize: 9.8,
  fullNameSize: 25,
  sectionHeadingSize: 11.8,
  entryHeaderSize: 10.2,
  titleSize: 15,
  contactSize: 9.6,
  lineHeight: 1.42,
  spaceBetween: 9,
  leftRightMarginMm: 15,
  topBottomMarginMm: 13,
  sectionSpacing: 13,
  photoShape: "circle",
};

export function NavyPhotoTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, NAVY_PHOTO_ID);
  const c = resolveTemplateColors(raw, NAVY_PHOTO_ID);
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);

  function Heading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 6px",
          paddingBottom: 2.5,
          borderBottom: `1.5px solid ${c.divider}`,
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 700,
          color: c.heading,
        }}
      >
        {title}
      </h2>
    );
  }

  function renderSection(key: CvSectionKey): ReactNode {
    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.summary} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div
                    key={exp.id}
                    className="cv-entry"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "112px minmax(0, 1fr) 115px",
                      columnGap: 14,
                      alignItems: "start",
                    }}
                  >
                    <div style={{ fontSize: base - 0.3, color: c.secondary, whiteSpace: "nowrap" }}>
                      {dates}
                    </div>
                    <div>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{exp.jobTitle}</span>
                        {exp.company.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.primary }}>
                            {", "}
                            {exp.company.trim()}
                          </span>
                        ) : null}
                      </div>
                      {renderBullets(getBulletsFromExp(exp), base, c.primary, c.accent, 1.5)}
                    </div>
                    <div style={{ textAlign: "right", fontSize: base - 0.3, color: c.secondary }}>
                      {exp.location.trim()}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {data.education.map((edu: CvEducation) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div
                    key={edu.id}
                    className="cv-entry"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "112px minmax(0, 1fr) 115px",
                      columnGap: 14,
                      alignItems: "start",
                    }}
                  >
                    <div style={{ fontSize: base - 0.3, color: c.secondary, whiteSpace: "nowrap" }}>
                      {dates}
                    </div>
                    <div>
                      <div style={{ fontSize: s.typography.entryHeaderSize, fontWeight: 700, color: c.primary }}>
                        {edu.degree}
                      </div>
                      {edu.institution.trim() ? (
                        <div style={{ fontSize: base, fontStyle: "italic", color: c.secondary }}>
                          {edu.institution.trim()}
                        </div>
                      ) : null}
                      {edu.description.trim() ? (
                        <p style={{ margin: "2px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                      ) : null}
                    </div>
                    <div style={{ textAlign: "right", fontSize: base - 0.3, color: c.secondary }}>
                      {edu.location.trim()}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.skills} />
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                columnGap: 24,
                rowGap: 4,
              }}
            >
              {data.skills.map((skill, i) => (
                <div key={i} style={{ fontSize: base, color: c.primary }}>
                  {skill}
                </div>
              ))}
            </div>
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.languages} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {data.languages.map((l) => (
                <div key={l.id}>
                  <div style={{ fontSize: base, fontWeight: 700, color: c.primary }}>{l.language.trim()}</div>
                  {l.level.trim() ? (
                    <div style={{ fontSize: base - 0.5, color: c.secondary }}>{l.level.trim()}</div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.certificates} />
            {renderTwoColBullets(data.certificates.map(formatCertLine), base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, c.title)}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <Heading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="navy-photo"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <PortraitSlot
          cv={cv}
          s={s}
          defaultShape="circle"
          defaultSize={124}
          accentBorder="#bfdbfe"
          showPlaceholder
          documentTitle={labels.documentTitle}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          {cv.personal.fullName.trim() ? (
            <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 800, color: c.heading, lineHeight: 1.12 }}>
              {cv.personal.fullName.trim()}
            </h1>
          ) : null}
          {cv.personal.professionalTitle.trim() ? (
            <div style={{ marginTop: 2, fontSize: s.header.titleSize, fontStyle: "italic", color: c.title }}>
              {cv.personal.professionalTitle.trim()}
            </div>
          ) : null}
          {data.contacts.length > 0 ? (
            <div
              style={{
                marginTop: 7,
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "4px 8px",
                fontSize: s.header.contactSize,
                color: c.primary,
              }}
            >
              {data.contacts.map((item, idx) => (
                <Fragment key={idx}>
                  {idx > 0 && <span style={{ color: c.heading, fontWeight: 700 }}>•</span>}
                  <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
                </Fragment>
              ))}
            </div>
          ) : null}
          {data.otherText ? (
            <div style={{ marginTop: 4, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
              {data.otherText}
            </div>
          ) : null}
        </div>
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}

// ===========================================================================
// 5 · MODERN BAND PHOTO (`band-photo`) — Circle Right + Gray Bands + 3-Col Skills (Noora)
// ===========================================================================

const BAND_PHOTO_ID: TemplateIdentity = {
  accent: "#111111",
  title: "#374151",
  body: "#1f2937",
  meta: "#4b5563",
  bullet: "#111111",
  link: "#1f2937",
  font: "sans-modern",
  baseSize: 10,
  fullNameSize: 23,
  sectionHeadingSize: 11.5,
  entryHeaderSize: 10.5,
  titleSize: 14.5,
  contactSize: 9.8,
  lineHeight: 1.44,
  spaceBetween: 10,
  leftRightMarginMm: 16,
  topBottomMarginMm: 14,
  sectionSpacing: 14,
  photoShape: "circle",
};

export function BandPhotoTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, BAND_PHOTO_ID);
  const c = resolveTemplateColors(raw, BAND_PHOTO_ID);
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);

  function BandHeading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 8px",
          padding: "4px 10px",
          backgroundColor: "#f0f0f0",
          textAlign: "center",
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 700,
          color: c.heading,
        }}
      >
        {title}
      </h2>
    );
  }

  function renderSection(key: CvSectionKey): ReactNode {
    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.summary} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div key={exp.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{exp.company.trim() || exp.jobTitle}</span>
                        {exp.company.trim() && exp.jobTitle.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.title }}>
                            {", "}
                            {exp.jobTitle.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {exp.location.trim() ? <div>{exp.location.trim()}</div> : null}
                      </div>
                    </div>
                    {renderBullets(getBulletsFromExp(exp), base, c.primary, c.accent)}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.education.map((edu) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div key={edu.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: c.primary }}>
                        <span style={{ fontWeight: 700 }}>{edu.degree}</span>
                        {edu.institution.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.title }}>
                            {", "}
                            {edu.institution.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {edu.location.trim() ? <div>{edu.location.trim()}</div> : null}
                      </div>
                    </div>
                    {edu.description.trim() ? (
                      <p style={{ margin: "3px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.skills} />
            {renderTwoColBullets(data.skills, base, c.primary, c.accent, 3)}
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.languages} />
            {renderTwoColBullets(
              data.languages.map((l) =>
                l.level.trim() ? `${l.language.trim()} (${l.level.trim()})` : l.language.trim(),
              ),
              base,
              c.primary,
              c.accent,
              2,
            )}
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.certificates} />
            {renderTwoColBullets(data.certificates.map(formatCertLine), base, c.primary, c.accent, 2)}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, c.title)}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <BandHeading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="band-photo"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px" }}>
            {cv.personal.fullName.trim() ? (
              <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 800, color: c.heading, lineHeight: 1.15 }}>
                {cv.personal.fullName.trim()}
              </h1>
            ) : null}
            {cv.personal.professionalTitle.trim() ? (
              <span style={{ fontSize: s.header.titleSize, fontStyle: "italic", color: c.title }}>
                {cv.personal.professionalTitle.trim()}
              </span>
            ) : null}
          </div>
          {data.contacts.length > 0 ? (
            <div
              style={{
                marginTop: 10,
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                columnGap: 20,
                rowGap: 5,
                fontSize: s.header.contactSize,
                color: c.primary,
              }}
            >
              {data.contacts.map((item, idx) => (
                <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <ContactSvg kind={item.kind} size={11} color={c.heading} />
                  <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
                </span>
              ))}
            </div>
          ) : null}
          {data.otherText ? (
            <div style={{ marginTop: 5, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
              {data.otherText}
            </div>
          ) : null}
        </div>
        <PortraitSlot
          cv={cv}
          s={s}
          defaultShape="circle"
          defaultSize={124}
          accentBorder="#e5e7eb"
          showPlaceholder
          documentTitle={labels.documentTitle}
        />
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}

// ===========================================================================
// 6 · MINT MODERN PHOTO (`mint-modern`) — Square Right + Mint Badges & Dividers (Nethmi)
// ===========================================================================

const MINT_MODERN_ID: TemplateIdentity = {
  accent: "#3DD598",
  title: "#111827",
  body: "#1f2937",
  meta: "#4b5563",
  bullet: "#111827",
  link: "#1f2937",
  font: "sans-modern",
  baseSize: 10.2,
  fullNameSize: 27,
  sectionHeadingSize: 11.5,
  entryHeaderSize: 10.8,
  titleSize: 15,
  contactSize: 10,
  lineHeight: 1.46,
  spaceBetween: 11,
  leftRightMarginMm: 16,
  topBottomMarginMm: 14,
  sectionSpacing: 15,
  photoShape: "rounded-portrait",
};

export function MintModernTemplate({ cv, labels }: TemplateProps) {
  const raw = cv.customization ?? defaultCvCustomization();
  const s = applyTemplateIdentity(raw, MINT_MODERN_ID);
  const c = resolveTemplateColors(raw, MINT_MODERN_ID);
  const mint = raw.colors.divider !== defaultCvCustomization().colors.divider
    ? raw.colors.divider
    : "#3DD598";
  const font = cvFontStack(s.typography.font);
  const base = s.typography.baseSize;
  const data = extractFiltered(cv);

  // Pair Languages + Certificates side-by-side at the bottom just like the reference
  const showLang = s.sections.visibility.languages && data.languages.length > 0;
  const showCert = s.sections.visibility.certificates && data.certificates.length > 0;
  const splitBottom = showLang && showCert;

  function MintHeading({ title }: { title: string }) {
    return (
      <h2
        style={{
          margin: "0 0 8px",
          paddingBottom: 4,
          borderBottom: `2px solid ${mint}`,
          fontSize: s.typography.sectionHeadingSize,
          fontWeight: 800,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          color: "#111827",
        }}
      >
        {title}
      </h2>
    );
  }

  const firstBottomKey = s.layout.sectionOrder.find(
    (k) => k === "languages" || k === "certificates",
  );

  function renderSection(key: CvSectionKey): ReactNode {
    if (splitBottom && (key === "languages" || key === "certificates")) {
      if (key !== firstBottomKey) return null;
      return (
        <section
          key="mint-split-bottom"
          style={{
            marginTop: s.sections.spacing,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            columnGap: 26,
          }}
        >
          <div>
            <MintHeading title={labels.languages} />
            <p style={{ margin: 0, fontSize: base, color: c.primary, lineHeight: 1.55 }}>
              {data.languages.map((l, idx) => (
                <Fragment key={l.id}>
                  {idx > 0 && "  •  "}
                  <strong style={{ fontWeight: 700 }}>{l.language.trim()}</strong>
                  {l.level.trim() ? ` (${l.level.trim()})` : ""}
                </Fragment>
              ))}
            </p>
          </div>
          <div>
            <MintHeading title={labels.certificates} />
            {renderBullets(
              data.certificates.map(formatCertLine),
              base,
              c.primary,
              "#111827",
              4,
            )}
          </div>
        </section>
      );
    }

    switch (key) {
      case "summary":
        return data.summary ? (
          <section key={key} style={{ marginTop: 14 }}>
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.summary}</p>
          </section>
        ) : null;
      case "experience":
        return data.experience.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.experience} />
            <div style={{ display: "flex", flexDirection: "column", gap: s.spacing.spaceBetween }}>
              {data.experience.map((exp) => {
                const dates = formatDates(exp.start, exp.end, exp.isCurrent, labels.present);
                return (
                  <div key={exp.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: "#111827" }}>
                        <span style={{ fontWeight: 700 }}>{exp.jobTitle}</span>
                        {exp.company.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.primary }}>
                            {", "}
                            {exp.company.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {exp.location.trim() ? <div>{exp.location.trim()}</div> : null}
                      </div>
                    </div>
                    {renderBullets(getBulletsFromExp(exp), base, c.primary, "#111827", 2.5)}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "education":
        return data.education.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.education} />
            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              {data.education.map((edu) => {
                const dates = formatDates(edu.start, edu.end, false, labels.present);
                return (
                  <div key={edu.id} className="cv-entry">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ fontSize: s.typography.entryHeaderSize, color: "#111827" }}>
                        <span style={{ fontWeight: 700 }}>{edu.degree}</span>
                        {edu.institution.trim() ? (
                          <span style={{ fontStyle: "italic", color: c.primary }}>
                            {", "}
                            {edu.institution.trim()}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ textAlign: "right", fontSize: base - 0.5, color: c.secondary, whiteSpace: "nowrap" }}>
                        {dates ? <div>{dates}</div> : null}
                        {edu.location.trim() ? <div>{edu.location.trim()}</div> : null}
                      </div>
                    </div>
                    {edu.description.trim() ? (
                      <p style={{ margin: "3px 0 0", fontSize: base, color: c.primary }}>{edu.description.trim()}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      case "skills":
        return data.skills.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.skills} />
            <p style={{ margin: 0, fontSize: base, color: c.primary, lineHeight: 1.6 }}>
              {data.skills.join("  •  ")}
            </p>
          </section>
        ) : null;
      case "languages":
        return data.languages.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.languages} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>
              {data.languages.map((l, idx) => (
                <Fragment key={l.id}>
                  {idx > 0 && "  •  "}
                  <strong>{l.language.trim()}</strong>
                  {l.level.trim() ? ` (${l.level.trim()})` : ""}
                </Fragment>
              ))}
            </p>
          </section>
        ) : null;
      case "certificates":
        return data.certificates.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.certificates} />
            {renderBullets(data.certificates.map(formatCertLine), base, c.primary, "#111827", 3)}
          </section>
        ) : null;
      case "projects":
        return data.projects.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.projects} />
            {renderProjectsStandard(data.projects, base, c.primary, c.secondary, "#111827")}
          </section>
        ) : null;
      case "interests":
        return data.interests.length ? (
          <section key={key} style={{ marginTop: s.sections.spacing }}>
            <MintHeading title={labels.interests} />
            <p style={{ margin: 0, fontSize: base, color: c.primary }}>{data.interests.join("  •  ")}</p>
          </section>
        ) : null;
    }
  }

  return (
    <article
      className="cv-sheet"
      data-cv-template="mint-modern"
      aria-label={labels.documentTitle}
      style={sheetStyle(s, font, base, s.spacing.lineHeight, c.primary)}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {cv.personal.fullName.trim() ? (
            <h1 style={{ margin: 0, fontSize: s.typography.fullNameSize, fontWeight: 800, color: "#111827", lineHeight: 1.1 }}>
              {cv.personal.fullName.trim()}
            </h1>
          ) : null}
          {cv.personal.professionalTitle.trim() ? (
            <div style={{ marginTop: 4, fontSize: s.header.titleSize, fontWeight: 400, color: "#111827" }}>
              {cv.personal.professionalTitle.trim()}
            </div>
          ) : null}
          {data.contacts.length > 0 ? (
            <div
              style={{
                marginTop: 12,
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                columnGap: 20,
                rowGap: 7,
                fontSize: s.header.contactSize,
                color: c.primary,
              }}
            >
              {data.contacts.map((item, idx) => (
                <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 5,
                      backgroundColor: mint,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <ContactSvg kind={item.kind} size={11} color="#ffffff" />
                  </span>
                  <ContactAnchor item={item} color={c.primary} linkColor={c.link} underline={s.links.underline} />
                </span>
              ))}
            </div>
          ) : null}
          {data.otherText ? (
            <div style={{ marginTop: 6, fontSize: s.header.contactSize - 0.5, color: c.secondary }}>
              {data.otherText}
            </div>
          ) : null}
        </div>
        <PortraitSlot
          cv={cv}
          s={s}
          defaultShape="rounded-portrait"
          defaultSize={118}
          accentBorder="#e5e7eb"
          showPlaceholder
          documentTitle={labels.documentTitle}
        />
      </header>

      {s.layout.sectionOrder.map((key) =>
        s.sections.visibility[key] ? renderSection(key) : null,
      )}
    </article>
  );
}
