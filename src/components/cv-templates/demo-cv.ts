/**
 * Demo CV for the TEMPLATE GALLERY ONLY.
 *
 * The template-selection screen renders each template with this neutral
 * sample document so the user can judge the complete visual identity of each
 * of the 6 designs before selecting. Photo-first templates also receive a
 * clean inline SVG portrait avatar so their circular / square photo placement
 * is immediately clear.
 *
 * HARD RULE: this data is ONLY for gallery thumbnails. It is never written to
 * the user's CvDocument, never persisted, and never used in the editor/PDF.
 */
import {
  cvEmpty,
  emptyCertificate,
  emptyEducation,
  emptyExperience,
  emptyLanguage,
  type CvDocument,
} from "@/lib/templates/cv";

/** Clean, lightweight vector portrait placeholder for photo-first gallery previews. */
export const DEMO_PORTRAIT_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">' +
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#dbeafe"/><stop offset="100%" stop-color="#bfdbfe"/>' +
      '</linearGradient></defs>' +
      '<rect width="160" height="160" fill="url(#bg)"/>' +
      '<circle cx="80" cy="60" r="28" fill="#1e3a5f"/>' +
      '<path d="M28 154c6-34 26-50 52-50s46 16 52 50z" fill="#1e3a5f"/>' +
      '<path d="M64 106l16 18 16-18" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>",
  );

export function buildDemoCv(options?: { withPhoto?: boolean }): CvDocument {
  const cv = cvEmpty();

  cv.personal.fullName = "Alex Morgan";
  cv.personal.professionalTitle = "Project Coordinator";
  cv.personal.email = "alex.morgan@email.com";
  cv.personal.phone = "+49 30 555 0187";
  cv.personal.location = "Berlin, Germany";
  cv.personal.linkedin = "linkedin.com/in/alex-morgan";
  if (options?.withPhoto) {
    cv.personal.photo = DEMO_PORTRAIT_DATA_URL;
  }

  cv.summary =
    "Organized project professional with 6+ years of experience coordinating cross-functional teams, budgets, and delivery timelines in B2B technology environments. Skilled in stakeholder communication, risk planning, and process improvement.";

  const e1 = emptyExperience();
  e1.jobTitle = "Project Coordinator";
  e1.company = "BrightPath Solutions";
  e1.location = "Berlin, Germany";
  e1.start = "01/2022";
  e1.isCurrent = true;
  e1.responsibilities = [
    "Coordinate end-to-end delivery of cross-functional projects for enterprise clients",
    "Plan budgets, milestones, and resource allocation across three product teams",
    "Maintain stakeholder reporting, risk registers, and client communication",
  ];
  const e2 = emptyExperience();
  e2.jobTitle = "Team Lead";
  e2.company = "Nexora Consulting";
  e2.location = "Munich, Germany";
  e2.start = "06/2019";
  e2.end = "12/2021";
  e2.responsibilities = [
    "Led a team of six analysts supporting operations and client success programs",
    "Improved project reporting and forecasting accuracy across key accounts",
  ];
  const e3 = emptyExperience();
  e3.jobTitle = "Operations Analyst";
  e3.company = "Horizon Logic";
  e3.location = "Hamburg, Germany";
  e3.start = "09/2017";
  e3.end = "05/2019";
  e3.responsibilities = [
    "Supported program planning, documentation, and status reporting",
    "Assisted with proposal preparation and delivery coordination",
  ];
  cv.experience = [e1, e2, e3];

  const d1 = emptyEducation();
  d1.degree = "Professional Certificate in Project Management";
  d1.institution = "TU Berlin";
  d1.location = "Berlin, Germany";
  d1.end = "2020";
  const d2 = emptyEducation();
  d2.degree = "Bachelor of Science in Business Administration";
  d2.institution = "University of Hamburg";
  d2.location = "Hamburg, Germany";
  d2.start = "2013";
  d2.end = "2017";
  cv.education = [d1, d2];

  cv.skills = [
    "Project Planning",
    "Stakeholder Management",
    "Budget Control",
    "Team Leadership",
    "Agile Delivery",
    "Process Improvement",
  ];

  const l1 = emptyLanguage();
  l1.language = "German";
  l1.level = "Fluent (C1)";
  const l2 = emptyLanguage();
  l2.language = "English";
  l2.level = "Native";
  const l3 = emptyLanguage();
  l3.language = "French";
  l3.level = "Intermediate";
  cv.languages = [l1, l2, l3];

  const c1 = emptyCertificate();
  c1.name = "Certified Project Management Professional (PMP)";
  const c2 = emptyCertificate();
  c2.name = "Certified ScrumMaster (CSM)";
  cv.certificates = [c1, c2];

  return cv;
}
