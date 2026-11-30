export const ACCENT_COLORS = [
  // Default. Darker than the brand gold so small headings stay readable (WCAG AA).
  { id: "gold", label: "Gold", hex: "#7b5800" },
  { id: "navy", label: "Navy", hex: "#1e3a5f" },
  { id: "forest", label: "Forest", hex: "#2d5741" },
  { id: "burgundy", label: "Burgundy", hex: "#7a2e3a" },
  { id: "slate", label: "Slate", hex: "#4a5568" },
  { id: "rust", label: "Rust", hex: "#b5502e" },
  { id: "teal", label: "Teal", hex: "#1f6f6f" },
  { id: "plum", label: "Plum", hex: "#5d3a7a" },
] as const;

export const DEFAULT_ACCENT_COLOR = ACCENT_COLORS[0].hex;

export const FONT_PAIRS = [
  {
    id: "editorial",
    label: "Editorial",
    display: "'Source Serif 4', Georgia, serif",
    body: "'Manrope', -apple-system, sans-serif",
  },
  {
    id: "elegant",
    label: "Elegant",
    display: "'Playfair Display', Georgia, serif",
    body: "'Inter', -apple-system, sans-serif",
  },
  {
    id: "classic",
    label: "Classic",
    display: "Georgia, 'Times New Roman', serif",
    body: "Arial, Helvetica, sans-serif",
  },
] as const;

export type FontPairId = (typeof FONT_PAIRS)[number]["id"];

export function getFontPair(id?: string) {
  return FONT_PAIRS.find((f) => f.id === id) ?? FONT_PAIRS[0];
}

/** Darkens a hex color by a percentage, for the "deep" variant used in text-on-light contexts. */
export function darkenHex(hex: string, amount = 0.25): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.max(0, Math.floor(((num >> 16) & 0xff) * (1 - amount)));
  const g = Math.max(0, Math.floor(((num >> 8) & 0xff) * (1 - amount)));
  const b = Math.max(0, Math.floor((num & 0xff) * (1 - amount)));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Lightens a hex color toward a soft tint, for chip/badge backgrounds. */
export function softenHex(hex: string, amount = 0.85): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.floor(((num >> 16) & 0xff) + (255 - ((num >> 16) & 0xff)) * amount);
  const g = Math.floor(((num >> 8) & 0xff) + (255 - ((num >> 8) & 0xff)) * amount);
  const b = Math.floor((num & 0xff) + (255 - (num & 0xff)) * amount);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Earlier versions used a lighter gold by default; show those resumes in today's gold. */
const LEGACY_DEFAULT_ACCENTS = ["#b8862e", "#94681c"];

/** The accent colour to draw with: the user's pick, or the default gold. */
export function resolveAccent(hex: string | undefined | null): string {
  if (!hex || LEGACY_DEFAULT_ACCENTS.includes(hex.toLowerCase())) return DEFAULT_ACCENT_COLOR;
  return hex;
}

function luminance(hex: string): number {
  const num = parseInt(hex.replace("#", ""), 16);
  const ch = [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG contrast ratio of a colour on white, 1 to 21. */
export function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

/** The accent, darkened step by step until small text in it reads clearly on white (at least 4.5:1). */
export function readableAccent(hex: string): string {
  let out = hex;
  for (let i = 0; i < 6 && contrastOnWhite(out) < 4.5; i++) out = darkenHex(out, 0.15);
  return out;
}

/** Company names in the accent colour: on unless the person turned it off. */
export function accentCompanyOn(c?: { accentCompany?: boolean } | null): boolean {
  return c?.accentCompany ?? true;
}

/** Templates that show skills as chips unless the person chooses otherwise. */
export const SKILL_CHIPS_BY_DEFAULT: readonly string[] = ["modern", "technical", "fresher", "spotlight"];

/** Whether skills print as chips: the person's choice, else the template's own look. Grouped skills stay as lines. */
export function skillChipsOn(
  c: { skillChips?: boolean } | null | undefined,
  template: string,
  grouped?: boolean
): boolean {
  if (grouped) return false;
  return c?.skillChips ?? SKILL_CHIPS_BY_DEFAULT.includes(template);
}
