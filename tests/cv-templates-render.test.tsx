import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CvDocument } from "@/components/cv-document";
import {
  CV_TEMPLATE_IDS,
  PHOTO_FIRST_CV_TEMPLATES,
  cvEmpty,
  resolveCvTemplateId,
  type CvDocument as CvDocModel,
} from "@/lib/templates/cv";
import type { CvLabels } from "@/components/cv-document";

const LABELS: CvLabels = {
  summary: "Summary",
  experience: "Professional Experience",
  education: "Education",
  skills: "Skills",
  languages: "Languages",
  certificates: "Certificates",
  projects: "Projects",
  interests: "Interests",
  present: "Present",
  documentTitle: "Your CV",
};

const SAMPLE_PHOTO = "data:image/png;base64,iVBORw0KGgo=";

function sampleCv(
  templateId: CvDocModel["templateId"],
  photo: string | null = null,
): CvDocModel {
  const cv = cvEmpty();
  cv.templateId = templateId;
  cv.personal.fullName = "Daniel Mercer";
  cv.personal.professionalTitle = "Vice President of Sales";
  cv.personal.email = "daniel.mercer@email.com";
  cv.personal.phone = "+1 312 555 0187";
  cv.personal.location = "Chicago, IL";
  cv.personal.linkedin = "linkedin.com/in/daniel-mercer";
  cv.personal.photo = photo;
  cv.summary =
    "Sales professional with 8+ years of experience supporting revenue growth in B2B technology environments.";
  cv.experience = [
    {
      id: "x1",
      jobTitle: "Sales Manager",
      company: "Nexora Solutions",
      location: "Chicago, Illinois",
      start: "01/2022",
      end: "",
      isCurrent: true,
      responsibilities: [
        "Manage a team of account executives across mid-market accounts",
        "Improve pipeline tracking and weekly forecast reporting accuracy",
      ],
      achievements: ["Lead client negotiations and support renewal growth opportunities"],
    },
    {
      id: "x2",
      jobTitle: "Senior Sales Specialist",
      company: "BrightPath Systems",
      location: "Chicago, Illinois",
      start: "06/2019",
      end: "12/2021",
      isCurrent: false,
      responsibilities: ["Delivered quarterly targets through consultative selling"],
      achievements: [],
    },
  ];
  cv.education = [
    {
      id: "e1",
      degree: "Professional Certificate in Sales Management",
      institution: "DePaul University",
      location: "Chicago, Illinois",
      start: "",
      end: "2018",
      description: "",
    },
    {
      id: "e2",
      degree: "Bachelor of Science in Marketing",
      institution: "Indiana University Bloomington",
      location: "Bloomington, Indiana",
      start: "2012",
      end: "2016",
      description: "",
    },
  ];
  cv.skills = [
    "Sales Strategy",
    "Enterprise Account Management",
    "Pipeline Management",
    "Negotiation",
    "Revenue Growth",
    "Team Leadership",
  ];
  cv.languages = [
    { id: "l1", language: "English", level: "Native" },
    { id: "l2", language: "Spanish", level: "Proficient" },
    { id: "l3", language: "French", level: "Conversational" },
  ];
  cv.certificates = [
    { id: "c1", name: "Certified Sales Leadership Professional", issuer: "CSLP", date: "2021", description: "" },
    { id: "c2", name: "Salesforce Certified Sales Representative", issuer: "Salesforce", date: "2020", description: "" },
  ];
  cv.projects = [
    { id: "p1", name: "Pricing Engine", role: "Lead", date: "2023", description: "Rebuilt pricing workflows.", technologies: "React, Node" },
  ];
  cv.interests = ["Chess", "Marathon running"];
  return cv;
}

const render = (id: CvDocModel["templateId"], photo: string | null = null) =>
  renderToStaticMarkup(<CvDocument cv={sampleCv(id, photo)} labels={LABELS} />);

describe("6 new CV template renderers (SSR smoke + visual signatures)", () => {
  it("exposes exactly 6 curated templates and migrates legacy IDs safely", () => {
    expect(CV_TEMPLATE_IDS).toEqual([
      "classic-serif",
      "executive-slate",
      "band-serif",
      "navy-photo",
      "band-photo",
      "mint-modern",
    ]);
    expect(resolveCvTemplateId("classic")).toBe("classic-serif");
    expect(resolveCvTemplateId("executive")).toBe("executive-slate");
    expect(resolveCvTemplateId("modern")).toBe("navy-photo");
    expect(resolveCvTemplateId("professional")).toBe("mint-modern");
    expect(resolveCvTemplateId("unknown")).toBe("classic-serif");
  });

  it("classic-serif: centered editorial serif header, uppercase headings, 2-column lists", () => {
    const html = render("classic-serif");
    expect(html).toContain('data-cv-template="classic-serif"');
    expect(html).toContain("Times New Roman");
    expect(html).toMatch(/<header[^>]*text-align:center/);
    expect(html).toMatch(/text-transform:uppercase/);
    expect(html).toContain("repeat(2, minmax(0, 1fr))");
    expect(html).toContain("Daniel Mercer");
  });

  it("executive-slate: slate-blue sans header, italic company, 3-column languages", () => {
    const html = render("executive-slate");
    expect(html).toContain('data-cv-template="executive-slate"');
    expect(html).toContain("#2C5270");
    expect(html).toContain("system-ui");
    expect(html).toContain("repeat(3, minmax(0, 1fr))");
    expect(html).toContain("Nexora Solutions");
  });

  it("band-serif: serif typography with centered soft gray heading bands", () => {
    const html = render("band-serif");
    expect(html).toContain('data-cv-template="band-serif"');
    expect(html).toContain("Times New Roman");
    expect(html).toContain("background-color:#efefef");
    expect(html).toContain("text-align:center");
  });

  it("navy-photo: circular portrait top-left, navy headings, 3-column timeline", () => {
    const htmlNoPhoto = render("navy-photo");
    expect(htmlNoPhoto).toContain('data-cv-template="navy-photo"');
    expect(htmlNoPhoto).toContain("#1B3B6F");
    expect(htmlNoPhoto).toContain("112px minmax(0, 1fr) 115px");
    expect(htmlNoPhoto).toContain('data-cv-photo-placeholder="true"');

    const htmlWithPhoto = render("navy-photo", SAMPLE_PHOTO);
    expect(htmlWithPhoto).toContain(`src="${SAMPLE_PHOTO}"`);
    expect(htmlWithPhoto).toContain("border-radius:50%");
    expect(htmlWithPhoto).not.toContain('data-cv-photo-placeholder="true"');
  });

  it("band-photo: circular portrait top-right, gray heading bands, 3-column skills", () => {
    const html = render("band-photo", SAMPLE_PHOTO);
    expect(html).toContain('data-cv-template="band-photo"');
    expect(html).toContain("background-color:#f0f0f0");
    expect(html).toContain("repeat(3, minmax(0, 1fr))");
    expect(html).toContain(`src="${SAMPLE_PHOTO}"`);
    expect(html).toContain("border-radius:50%");
  });

  it("mint-modern: large rounded portrait top-right, mint badges & dividers, split bottom row", () => {
    const html = render("mint-modern", SAMPLE_PHOTO);
    expect(html).toContain('data-cv-template="mint-modern"');
    expect(html).toContain("#3DD598");
    expect(html).toContain(`src="${SAMPLE_PHOTO}"`);
    expect(html).toContain("width:118px;height:151px");
    expect(html).toContain("English");
    expect(html).toContain("Certified Sales Leadership Professional");
  });

  it("renders user's uploaded photo gracefully across ALL 6 templates", () => {
    for (const id of CV_TEMPLATE_IDS) {
      const html = render(id, SAMPLE_PHOTO);
      expect(html, `${id} should render uploaded photo`).toContain(`src="${SAMPLE_PHOTO}"`);
    }
    expect(PHOTO_FIRST_CV_TEMPLATES.size).toBe(3);
  });

  it("end-only dates render without a leading dash", () => {
    const html = render("executive-slate");
    expect(html).not.toContain("– 2018");
    expect(html).toContain("2018");
  });
});
