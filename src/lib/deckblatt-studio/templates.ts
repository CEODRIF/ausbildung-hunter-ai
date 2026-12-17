/**
 * 20 Agency-Grade Professional German A4 Deckblatt Templates —
 * 2 Dedicated Signature Designs for Each of the 10 German Career Sectors.
 *
 * Every template pairs:
 *  - A bespoke sector assignment (`sectorId`) so each sector has 2 tailored
 *    designs (typically one light/editorial + one bold/executive variant)
 *  - One of 8 distinct DIN A4 layout architectures
 *  - A dedicated vector motif/watermark rendered at crisp print resolution
 *  - Refined typography pairing, portrait geometry, and curated luxury palette
 */
import type { DeckblattSectorId } from "./fields";

export type DeckblattTemplateCategory =
  | "classic"
  | "modern"
  | "executive"
  | "creative"
  | "minimal";

export type DeckblattLayoutVariant =
  | "curved-canopy" // Sweeping editorial curved hero wave + halo portrait + floating cards
  | "executive-sidebar" // Full-height structured left architectural rail + wide right editorial
  | "luxury-frame" // Double metallic hairline frame + arched portrait + prestige header
  | "diagonal-sweep" // Dynamic angled color band + offset studio portrait + crisp lower grid
  | "midnight-glass" // Dramatic dark upper studio + luminous hairline + floating white sheet
  | "blueprint-split" // Technical CAD upper band + left accent bar + side-by-side portrait & highlights
  | "editorial-magazine" // High-fashion asymmetric Vogue/Swiss cover with dramatic typography
  | "swiss-corridor"; // Clean International Typographic Style with dual vertical corridor

export type DeckblattPhotoShape = "circle" | "rounded" | "arch" | "portrait";

export type DeckblattMotif =
  | "medical-pulse"
  | "medical-cross"
  | "hospitality-diamond"
  | "culinary-ornament"
  | "it-circuit"
  | "it-dotgrid"
  | "cad-blueprint"
  | "gear-precision"
  | "architect-elevation"
  | "bauhaus-blocks"
  | "executive-pinstripe"
  | "corporate-crest"
  | "logistics-routes"
  | "supply-grid"
  | "botanical-arcs"
  | "pedagogy-rings"
  | "editorial-monogram"
  | "luxury-medallion"
  | "royal-chevron"
  | "swiss-ruler";

export interface DeckblattStudioTemplate {
  id: string;
  number: number;
  name: string;
  sectorId: DeckblattSectorId;
  category: DeckblattTemplateCategory;
  layout: DeckblattLayoutVariant;
  photoShape: DeckblattPhotoShape;
  motif: DeckblattMotif;
  serifTitle?: boolean;
  palette: {
    pageBg: string;
    cardBg: string;
    primary: string;
    primaryDeep: string;
    accent: string;
    accentSoft: string;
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
  // =========================================================================
  // 1. HEALTH & NURSING (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-01",
    number: 1,
    name: "Heidelberg Klinik Pure",
    sectorId: "health",
    category: "modern",
    layout: "curved-canopy",
    photoShape: "circle",
    motif: "medical-pulse",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F2FBF9",
      primary: "#0E6B64",
      primaryDeep: "#094A45",
      accent: "#14B8A6",
      accentSoft: "#CCFBF1",
      text: "#0F2F2D",
      muted: "#4B6361",
      onPrimary: "#FFFFFF",
      border: "#BCEAE2",
    },
    backdropMood:
      "serene German hospital minimalism, calm emerald-teal soft curved light waves on bright pearl",
  },
  {
    id: "tpl-02",
    number: 2,
    name: "Charité Care Executive",
    sectorId: "health",
    category: "executive",
    layout: "executive-sidebar",
    photoShape: "rounded",
    motif: "medical-cross",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F4F9FC",
      primary: "#103D54",
      primaryDeep: "#0A2838",
      accent: "#0EA5E9",
      accentSoft: "#E0F2FE",
      text: "#0F1E2B",
      muted: "#4B5F70",
      onPrimary: "#F8FAFC",
      border: "#CFE4F2",
    },
    backdropMood:
      "clinical medical navy-petrol architectural glass with gentle sky-blue light refractions",
  },

  // =========================================================================
  // 2. HOSPITALITY & GASTRONOMY (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-03",
    number: 3,
    name: "Grand Hotel Prestige",
    sectorId: "hospitality",
    category: "executive",
    layout: "luxury-frame",
    photoShape: "arch",
    motif: "hospitality-diamond",
    serifTitle: true,
    palette: {
      pageBg: "#FCFBF7",
      cardBg: "#F6F1E6",
      primary: "#2C1E17",
      primaryDeep: "#1B110C",
      accent: "#B8893A",
      accentSoft: "#F3E6CC",
      text: "#241913",
      muted: "#6B5A4E",
      onPrimary: "#FDF8EE",
      border: "#E2D4BC",
    },
    backdropMood:
      "five-star luxury European hotel lobby ambiance, deep espresso velvet and warm champagne gold sheen",
  },
  {
    id: "tpl-04",
    number: 4,
    name: "Kulinarik Atelier Warm",
    sectorId: "hospitality",
    category: "creative",
    layout: "diagonal-sweep",
    photoShape: "circle",
    motif: "culinary-ornament",
    serifTitle: true,
    palette: {
      pageBg: "#FFFDFA",
      cardBg: "#FAF3EC",
      primary: "#6E1E2B",
      primaryDeep: "#4B111B",
      accent: "#C88A3B",
      accentSoft: "#F6E4CB",
      text: "#231417",
      muted: "#685055",
      onPrimary: "#FFF9F5",
      border: "#E9D2C8",
    },
    backdropMood:
      "fine dining Michelin hospitality atmosphere, rich bordeaux and brushed warm bronze soft glow",
  },

  // =========================================================================
  // 3. IT, SOFTWARE & MEDIA (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-05",
    number: 5,
    name: "Berlin Tech Midnight",
    sectorId: "it",
    category: "modern",
    layout: "midnight-glass",
    photoShape: "rounded",
    motif: "it-circuit",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F2F7FF",
      primary: "#0B1426",
      primaryDeep: "#050A14",
      accent: "#38BDF8",
      accentSoft: "#DBEAFE",
      text: "#0F172A",
      muted: "#475569",
      onPrimary: "#F8FAFC",
      border: "#CBD8EE",
    },
    backdropMood:
      "sleek dark midnight technology studio surface with subtle glowing cyan geometric circuit light",
  },
  {
    id: "tpl-06",
    number: 6,
    name: "Silicon Minimal Grid",
    sectorId: "it",
    category: "minimal",
    layout: "blueprint-split",
    photoShape: "portrait",
    motif: "it-dotgrid",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F5F7FF",
      primary: "#28266E",
      primaryDeep: "#18164A",
      accent: "#6366F1",
      accentSoft: "#E0E7FF",
      text: "#111827",
      muted: "#4B5563",
      onPrimary: "#FFFFFF",
      border: "#D5DBFA",
    },
    backdropMood:
      "clean modern software design studio, indigo-slate subtle dot matrix and soft electric violet light",
  },

  // =========================================================================
  // 4. ENGINEERING, INDUSTRY & ELECTRICAL (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-07",
    number: 7,
    name: "Stuttgart CAD Blueprint",
    sectorId: "engineering",
    category: "modern",
    layout: "blueprint-split",
    photoShape: "portrait",
    motif: "cad-blueprint",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F1F6FA",
      primary: "#163554",
      primaryDeep: "#0D2238",
      accent: "#0284C7",
      accentSoft: "#E0F2FE",
      text: "#0F1F2E",
      muted: "#485E73",
      onPrimary: "#FFFFFF",
      border: "#C7DCEB",
    },
    backdropMood:
      "German precision automotive engineering blueprint, deep Prussian blue with fine geometric technical lines",
  },
  {
    id: "tpl-08",
    number: 8,
    name: "Industrie Präzision",
    sectorId: "engineering",
    category: "executive",
    layout: "swiss-corridor",
    photoShape: "rounded",
    motif: "gear-precision",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F3F5F8",
      primary: "#273447",
      primaryDeep: "#18212E",
      accent: "#2563EB",
      accentSoft: "#DBEAFE",
      text: "#111827",
      muted: "#4B5563",
      onPrimary: "#FFFFFF",
      border: "#CBD5E1",
    },
    backdropMood:
      "brushed German titanium steel and cobalt industrial precision surface, clean studio lighting",
  },

  // =========================================================================
  // 5. CONSTRUCTION & SKILLED TRADES (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-09",
    number: 9,
    name: "Meister Handwerk Copper",
    sectorId: "construction",
    category: "executive",
    layout: "executive-sidebar",
    photoShape: "portrait",
    motif: "architect-elevation",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#FAF6F1",
      primary: "#232120",
      primaryDeep: "#141312",
      accent: "#C26A27",
      accentSoft: "#FBE9D7",
      text: "#1C1917",
      muted: "#57534E",
      onPrimary: "#FAF6F1",
      border: "#E5D8CA",
    },
    backdropMood:
      "modern German architecture studio, matte dark basalt and warm brushed copper structural lines",
  },
  {
    id: "tpl-10",
    number: 10,
    name: "Bauhaus Struktur",
    sectorId: "construction",
    category: "creative",
    layout: "swiss-corridor",
    photoShape: "rounded",
    motif: "bauhaus-blocks",
    palette: {
      pageBg: "#FDFCF9",
      cardBg: "#F5F2EB",
      primary: "#1D3C6A",
      primaryDeep: "#122645",
      accent: "#C85A2B",
      accentSoft: "#FBE5DA",
      text: "#18181B",
      muted: "#52525B",
      onPrimary: "#FFFFFF",
      border: "#DED8CB",
    },
    backdropMood:
      "authentic German Bauhaus architectural minimalism, cobalt slate and warm terracotta geometric planes",
  },

  // =========================================================================
  // 6. BUSINESS, RETAIL & OFFICE (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-11",
    number: 11,
    name: "Frankfurt Banking Gold",
    sectorId: "business",
    category: "executive",
    layout: "midnight-glass",
    photoShape: "portrait",
    motif: "executive-pinstripe",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F9F8F5",
      primary: "#171A21",
      primaryDeep: "#0D0F14",
      accent: "#C69B46",
      accentSoft: "#F5ECD7",
      text: "#171A21",
      muted: "#525866",
      onPrimary: "#FAFAFA",
      border: "#E2DFD7",
    },
    backdropMood:
      "Frankfurt financial district executive dark slate texture with ultra-subtle champagne gold pinstripe glow",
  },
  {
    id: "tpl-12",
    number: 12,
    name: "München Corporate Navy",
    sectorId: "business",
    category: "classic",
    layout: "luxury-frame",
    photoShape: "circle",
    motif: "corporate-crest",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F4F7FB",
      primary: "#13294B",
      primaryDeep: "#0B1A33",
      accent: "#2B6CB0",
      accentSoft: "#DBEAFE",
      text: "#0F1D33",
      muted: "#4A5C73",
      onPrimary: "#FFFFFF",
      border: "#D2DFEE",
    },
    backdropMood:
      "timeless Munich corporate headquarters navy-sapphire subtle architectural light, crisp formal elegance",
  },

  // =========================================================================
  // 7. LOGISTICS, WAREHOUSE & TRANSPORT (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-13",
    number: 13,
    name: "Hamburg Cargo Cobalt",
    sectorId: "logistics",
    category: "modern",
    layout: "diagonal-sweep",
    photoShape: "rounded",
    motif: "logistics-routes",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F0F6FF",
      primary: "#184185",
      primaryDeep: "#0F2B5C",
      accent: "#0EA5E9",
      accentSoft: "#E0F2FE",
      text: "#0F1E36",
      muted: "#475973",
      onPrimary: "#FFFFFF",
      border: "#CCE0FA",
    },
    backdropMood:
      "modern Hamburg maritime logistics cobalt blue abstract speed lines and clean geometric horizons",
  },
  {
    id: "tpl-14",
    number: 14,
    name: "Global Supply Slate",
    sectorId: "logistics",
    category: "executive",
    layout: "executive-sidebar",
    photoShape: "portrait",
    motif: "supply-grid",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F3F7FA",
      primary: "#1E2F42",
      primaryDeep: "#121E2B",
      accent: "#0D9488",
      accentSoft: "#CCFBF1",
      text: "#111C29",
      muted: "#4A5E72",
      onPrimary: "#F8FAFC",
      border: "#D0DDE8",
    },
    backdropMood:
      "structured global freight network slate navy with crisp teal parallel architectural corridors",
  },

  // =========================================================================
  // 8. SOCIAL CARE & EDUCATION (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-15",
    number: 15,
    name: "Freiburg Harmonie Sage",
    sectorId: "education",
    category: "modern",
    layout: "curved-canopy",
    photoShape: "circle",
    motif: "botanical-arcs",
    palette: {
      pageBg: "#FFFEFB",
      cardBg: "#F2F8F4",
      primary: "#235946",
      primaryDeep: "#173D30",
      accent: "#3B9A77",
      accentSoft: "#D6F2E5",
      text: "#183329",
      muted: "#4E685E",
      onPrimary: "#FFFFFF",
      border: "#C7E3D4",
    },
    backdropMood:
      "warm organic Freiburg forest sage green gentle curved daylight waves, calm welcoming atmosphere",
  },
  {
    id: "tpl-16",
    number: 16,
    name: "Pädagogik Licht",
    sectorId: "education",
    category: "minimal",
    layout: "luxury-frame",
    photoShape: "arch",
    motif: "pedagogy-rings",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F3F8FC",
      primary: "#2F5D7C",
      primaryDeep: "#1E4057",
      accent: "#60A5FA",
      accentSoft: "#DBEAFE",
      text: "#173042",
      muted: "#51697A",
      onPrimary: "#FFFFFF",
      border: "#CFE2F0",
    },
    backdropMood:
      "airy Scandinavian education studio soft sky blue and ivory concentric serene light arcs",
  },

  // =========================================================================
  // 9. BEAUTY, OPTICS & SERVICES (2 dedicated templates)
  // =========================================================================
  {
    id: "tpl-17",
    number: 17,
    name: "Atelier Vogue Noir",
    sectorId: "beauty_service",
    category: "creative",
    layout: "editorial-magazine",
    photoShape: "arch",
    motif: "editorial-monogram",
    serifTitle: true,
    palette: {
      pageBg: "#FAF9F7",
      cardBg: "#F2EFEA",
      primary: "#141414",
      primaryDeep: "#080808",
      accent: "#B8935A",
      accentSoft: "#EFE6D5",
      text: "#141414",
      muted: "#57534E",
      onPrimary: "#FFFFFF",
      border: "#DDD6CA",
    },
    backdropMood:
      "high-fashion Viennese editorial cover minimalism, ivory linen marble and sleek matte black accent",
  },
  {
    id: "tpl-18",
    number: 18,
    name: "Potsdam Rose & Sand",
    sectorId: "beauty_service",
    category: "minimal",
    layout: "curved-canopy",
    photoShape: "arch",
    motif: "luxury-medallion",
    serifTitle: true,
    palette: {
      pageBg: "#FDFBF9",
      cardBg: "#F7F1EB",
      primary: "#5E463B",
      primaryDeep: "#3F2E26",
      accent: "#C48B73",
      accentSoft: "#F5E4DC",
      text: "#2B1F1A",
      muted: "#6F5B52",
      onPrimary: "#FFFDFB",
      border: "#E8D9CE",
    },
    backdropMood:
      "refined luxury salon studio warm sandstone, soft blush-bronze silk light and minimalist curves",
  },

  // =========================================================================
  // 10. UNIVERSAL / CUSTOM (2 flagship timeless templates)
  // =========================================================================
  {
    id: "tpl-19",
    number: 19,
    name: "Berlin Signature Royal",
    sectorId: "custom",
    category: "classic",
    layout: "midnight-glass",
    photoShape: "circle",
    motif: "royal-chevron",
    serifTitle: true,
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F5F7FB",
      primary: "#0E2240",
      primaryDeep: "#071326",
      accent: "#C99A3B",
      accentSoft: "#F5E9CE",
      text: "#0F1C30",
      muted: "#4B5C73",
      onPrimary: "#FFFFFF",
      border: "#D4DFEE",
    },
    backdropMood:
      "flagship Berlin royal navy architectural studio with subtle brushed gold geometric light",
  },
  {
    id: "tpl-20",
    number: 20,
    name: "Zürich Swiss Timeless",
    sectorId: "custom",
    category: "minimal",
    layout: "editorial-magazine",
    photoShape: "portrait",
    motif: "swiss-ruler",
    palette: {
      pageBg: "#FFFFFF",
      cardBg: "#F6F7F9",
      primary: "#18181B",
      primaryDeep: "#09090B",
      accent: "#2563EB",
      accentSoft: "#DBEAFE",
      text: "#111827",
      muted: "#52525B",
      onPrimary: "#FFFFFF",
      border: "#E4E4E7",
    },
    backdropMood:
      "museum-grade Swiss International Typographic minimalism, crisp alabaster paper and subtle slate rule",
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

/** Return the 2 bespoke Deckblatt templates designed specifically for a sector. */
export function getTemplatesForSector(
  sectorId: DeckblattSectorId,
): readonly DeckblattStudioTemplate[] {
  return DECKBLATT_STUDIO_TEMPLATES.filter((t) => t.sectorId === sectorId);
}
