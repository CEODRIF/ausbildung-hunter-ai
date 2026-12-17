/**
 * 20 Studio-Grade Professional German A4 Deckblatt Templates.
 *
 * Each template defines a complete visual architecture (layout variant, photo
 * frame geometry, color tokens, typography hierarchy, and accent geometry) so
 * the AI enhances the template with subtle sector-matched backdrop texture and
 * crisp German cover copy instead of trying to draw text or faces from scratch.
 *
 * Shared by BOTH:
 *  - DeckblattStudioSheet (responsive HTML/CSS live A4 preview)
 *  - renderDeckblattStudioCanvas + exportDeckblattStudioPdf (1240×1754 print PNG & A4 PDF)
 */

export type DeckblattTemplateCategory =
  | "classic"
  | "modern"
  | "executive"
  | "creative"
  | "minimal";

export type DeckblattLayoutVariant =
  | "top-banner" // Full-width hero banner at top + centered photo overlapping card
  | "left-rail" // Colored 34% left sidebar with photo & contact + crisp right editorial canvas
  | "split-diagonal" // Diagonal color sweep top-left + modern asymmetric right photo
  | "framed-editorial" // Elegant outer border frame + centered arch/rounded portrait
  | "dark-hero" // Deep executive upper half with AI texture + crisp white lower contact sheet
  | "side-stripe"; // Clean Swiss white sheet with bold vertical dual stripe on left

export type DeckblattPhotoShape = "circle" | "rounded" | "arch" | "square";

export interface DeckblattStudioTemplate {
  id: string;
  number: number;
  name: string;
  category: DeckblattTemplateCategory;
  layout: DeckblattLayoutVariant;
  photoShape: DeckblattPhotoShape;
  serifTitle?: boolean;
  palette: {
    pageBg: string;
    cardBg: string;
    primary: string;
    primaryDeep: string;
    accent: string;
    text: string;
    muted: string;
    onPrimary: string;
    border: string;
  };
  /** Visual mood prompt fragment blended with the user's chosen sector. */
  backdropMood: string;
}

export const DECKBLATT_A4_WIDTH = 1240;
export const DECKBLATT_A4_HEIGHT = 1754;

export const DECKBLATT_STUDIO_TEMPLATES: readonly DeckblattStudioTemplate[] = [
  {
    id: "tpl-01",
    number: 1,
    name: "Berlin Classic Navy",
    category: "classic",
    layout: "top-banner",
    photoShape: "circle",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F8FAFC",
      primary: "#0F2544",
      primaryDeep: "#09172B",
      accent: "#C89B3C",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#E2E8F0",
    },
    backdropMood: "deep royal navy subtle architectural lines with soft warm gold light",
  },
  {
    id: "tpl-02",
    number: 2,
    name: "München Executive Slate",
    category: "executive",
    layout: "left-rail",
    photoShape: "rounded",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F8FAFC",
      primary: "#1E293B",
      primaryDeep: "#0F172A",
      accent: "#3B82F6",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#F8FAFC",
      border: "#E2E8F0",
    },
    backdropMood: "modern Munich slate steel minimalism with crisp cool blue glow",
  },
  {
    id: "tpl-03",
    number: 3,
    name: "Hamburg Maritime Blue",
    category: "modern",
    layout: "split-diagonal",
    photoShape: "rounded",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F0F7FF",
      primary: "#1D4ED8",
      primaryDeep: "#1E3A8A",
      accent: "#0EA5E9",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#DBEAFE",
    },
    backdropMood: "crisp maritime cobalt blue abstract diagonal waves, clean daylight",
  },
  {
    id: "tpl-04",
    number: 4,
    name: "Frankfurt Finance Charcoal",
    category: "executive",
    layout: "dark-hero",
    photoShape: "square",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#FAF9F6",
      primary: "#18181B",
      primaryDeep: "#09090B",
      accent: "#D4AF37",
      text: "#18181B",
      muted: "#52525B",
      onPrimary: "#FAFAFA",
      border: "#E4E4E7",
    },
    backdropMood: "luxury Frankfurt banking charcoal dark silk texture with champagne gold sheen",
  },
  {
    id: "tpl-05",
    number: 5,
    name: "Heidelberg Medical Teal",
    category: "modern",
    layout: "top-banner",
    photoShape: "circle",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F0FDFA",
      primary: "#0F766E",
      primaryDeep: "#115E59",
      accent: "#14B8A6",
      text: "#134E4A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#CCFBF1",
    },
    backdropMood: "calm clinical teal and soft mint geometric wave texture, pure daylight",
  },
  {
    id: "tpl-06",
    number: 6,
    name: "Bavaria Hospitality Gold",
    category: "classic",
    layout: "framed-editorial",
    photoShape: "arch",
    serifTitle: true,
    palette: {
      pageBg: "#FCFBF8",
      cardBg: "#F5F1E8",
      primary: "#3D2B1F",
      primaryDeep: "#261911",
      accent: "#B8860B",
      text: "#291D16",
      muted: "#6B5B4D",
      onPrimary: "#FDF8EE",
      border: "#E5DBC8",
    },
    backdropMood: "warm luxury hotel espresso and champagne gold subtle plaster texture",
  },
  {
    id: "tpl-07",
    number: 7,
    name: "Stuttgart Engineering Steel",
    category: "modern",
    layout: "side-stripe",
    photoShape: "square",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F1F5F9",
      primary: "#334155",
      primaryDeep: "#1E293B",
      accent: "#0284C7",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#CBD5E1",
    },
    backdropMood: "precision industrial steel grey and sky-blue technical wireframe lines",
  },
  {
    id: "tpl-08",
    number: 8,
    name: "Köln Creative Coral",
    category: "creative",
    layout: "split-diagonal",
    photoShape: "circle",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#FFF7F5",
      primary: "#C2410C",
      primaryDeep: "#9A3412",
      accent: "#FB923C",
      text: "#1C1917",
      muted: "#57534E",
      onPrimary: "#FFFFFF",
      border: "#FED7AA",
    },
    backdropMood: "modern editorial warm terracotta and coral soft abstract light curves",
  },
  {
    id: "tpl-09",
    number: 9,
    name: "Zürich Minimal Ivory",
    category: "minimal",
    layout: "framed-editorial",
    photoShape: "rounded",
    palette: {
      pageBg: "#FAFAF9",
      cardBg: "#FFFFFF",
      primary: "#1C1917",
      primaryDeep: "#0C0A09",
      accent: "#78716C",
      text: "#1C1917",
      muted: "#57534E",
      onPrimary: "#FFFFFF",
      border: "#D6D3D1",
    },
    backdropMood: "Swiss minimalist warm ivory paper texture with ultra-subtle hairline light",
  },
  {
    id: "tpl-10",
    number: 10,
    name: "Düsseldorf Corporate Indigo",
    category: "executive",
    layout: "top-banner",
    photoShape: "rounded",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#EEF2FF",
      primary: "#312E81",
      primaryDeep: "#1E1B4B",
      accent: "#6366F1",
      text: "#1E1B4B",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#C7D2FE",
    },
    backdropMood: "refined deep indigo corporate glass reflections with soft violet glow",
  },
  {
    id: "tpl-11",
    number: 11,
    name: "Leipzig Bauhaus Grid",
    category: "creative",
    layout: "side-stripe",
    photoShape: "square",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F8FAFC",
      primary: "#1E40AF",
      primaryDeep: "#1E3A8A",
      accent: "#EAB308",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#CBD5E1",
    },
    backdropMood: "authentic German Bauhaus geometric cobalt blue and warm yellow accents",
  },
  {
    id: "tpl-12",
    number: 12,
    name: "Freiburg Eco Emerald",
    category: "modern",
    layout: "left-rail",
    photoShape: "circle",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#ECFDF5",
      primary: "#065F46",
      primaryDeep: "#064E3B",
      accent: "#10B981",
      text: "#064E3B",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#A7F3D0",
    },
    backdropMood: "fresh Black Forest emerald and soft sage organic geometric light",
  },
  {
    id: "tpl-13",
    number: 13,
    name: "Dresden Royal Burgundy",
    category: "classic",
    layout: "dark-hero",
    photoShape: "arch",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#FDF2F4",
      primary: "#6B1D30",
      primaryDeep: "#4C1020",
      accent: "#D97706",
      text: "#1F1216",
      muted: "#57474C",
      onPrimary: "#FFF8F9",
      border: "#F3D1DA",
    },
    backdropMood: "refined deep burgundy silk editorial texture with soft warm bronze light",
  },
  {
    id: "tpl-14",
    number: 14,
    name: "Hannover Tech Midnight",
    category: "modern",
    layout: "dark-hero",
    photoShape: "rounded",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F0F9FF",
      primary: "#0B162C",
      primaryDeep: "#050B17",
      accent: "#38BDF8",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#F8FAFC",
      border: "#BAE6FD",
    },
    backdropMood: "sleek midnight dark navy technology surface with subtle cyan light beams",
  },
  {
    id: "tpl-15",
    number: 15,
    name: "Nürnberg Craft Copper",
    category: "creative",
    layout: "left-rail",
    photoShape: "square",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#FAF6F2",
      primary: "#292524",
      primaryDeep: "#1C1917",
      accent: "#B45309",
      text: "#1C1917",
      muted: "#57534E",
      onPrimary: "#FAF6F2",
      border: "#E7DDD3",
    },
    backdropMood: "warm handcrafted anthracite and brushed copper metallic minimalist texture",
  },
  {
    id: "tpl-16",
    number: 16,
    name: "Bremen Nordic Mist",
    category: "minimal",
    layout: "top-banner",
    photoShape: "circle",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F1F5F9",
      primary: "#3B6E8C",
      primaryDeep: "#274C63",
      accent: "#7DD3FC",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#E2E8F0",
    },
    backdropMood: "calm Scandinavian Nordic mist blue and airy soft white light gradients",
  },
  {
    id: "tpl-17",
    number: 17,
    name: "Wien Editorial Mono",
    category: "minimal",
    layout: "side-stripe",
    photoShape: "arch",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F4F4F5",
      primary: "#111827",
      primaryDeep: "#030712",
      accent: "#6B7280",
      text: "#111827",
      muted: "#4B5563",
      onPrimary: "#FFFFFF",
      border: "#D1D5DB",
    },
    backdropMood: "high-fashion Viennese monochrome architectural marble and soft light",
  },
  {
    id: "tpl-18",
    number: 18,
    name: "Aachen Precision Cobalt",
    category: "modern",
    layout: "side-stripe",
    photoShape: "rounded",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#EFF6FF",
      primary: "#1E3A8A",
      primaryDeep: "#172554",
      accent: "#2563EB",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#BFDBFE",
    },
    backdropMood: "clean German university cobalt blue engineering precision lines",
  },
  {
    id: "tpl-19",
    number: 19,
    name: "Bonn Diplomatic Sapphire",
    category: "classic",
    layout: "framed-editorial",
    photoShape: "circle",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F4F7FB",
      primary: "#1B365D",
      primaryDeep: "#102340",
      accent: "#3B82F6",
      text: "#102340",
      muted: "#475569",
      onPrimary: "#FFFFFF",
      border: "#D3DFEE",
    },
    backdropMood: "diplomatic sapphire blue classic fine paper grain with subtle crest glow",
  },
  {
    id: "tpl-20",
    number: 20,
    name: "Potsdam Warm Sand",
    category: "minimal",
    layout: "split-diagonal",
    photoShape: "arch",
    palette: {
      pageBg: "#FCFBF9",
      cardBg: "#F4EFE6",
      primary: "#6B5744",
      primaryDeep: "#4A3B2D",
      accent: "#C2956E",
      text: "#2C221A",
      muted: "#6B5B4D",
      onPrimary: "#FFFFFF",
      border: "#E6DDD0",
    },
    backdropMood: "warm sandstone beige and soft cream editorial natural daylight texture",
  },
] as const;

export function getDeckblattStudioTemplate(
  id: string | null | undefined,
): DeckblattStudioTemplate {
  return (
    DECKBLATT_STUDIO_TEMPLATES.find((t) => t.id === id) ??
    DECKBLATT_STUDIO_TEMPLATES[0]
  );
}
