/**
 * Text colours, highlight colours, font sizes and fonts for notes. Shared by
 * the editor toolbar and the server-side sanitizer: colours must be plain
 * #rrggbb hex, sizes a whole number of px in range, fonts from FONTS.
 */

export type NamedColor = { name: string; value: string };

// ─── Colours ────────────────────────────────────────────────────────────────
const HEX_RE = /^#[0-9a-f]{6}$/;
const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/** Returns the colour as lowercase #rrggbb, or null if it is anything else. */
export function hexColor(v: unknown): string | null {
  const s = norm(v);
  if (HEX_RE.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return null;
}

function mix(hex: string, target: number, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (target - c) * amount));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Relative luminance (0 = black, 1 = white). */
export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Readable text colour on top of a background colour. */
export const textOn = (bg: string) => (luminance(bg) > 0.4 ? "#1f2937" : "#ffffff");

const THEME_BASE: NamedColor[] = [
  { name: "White", value: "#ffffff" },
  { name: "Black", value: "#000000" },
  { name: "Slate", value: "#e7e6e6" },
  { name: "Navy", value: "#1f3a5f" },
  { name: "Blue", value: "#3b74c4" },
  { name: "Coral", value: "#e0703c" },
  { name: "Silver", value: "#a3a3a3" },
  { name: "Gold", value: "#e8b931" },
  { name: "Sky", value: "#4a9fd8" },
  { name: "Leaf", value: "#5fa944" },
];

/**
 * Theme grid: one row of base colours, then five rows of variations
 * (lighter 80/60/40%, darker 25/50%), column by column like an office suite.
 */
export const THEME_GRID: NamedColor[][] = (() => {
  const rows: NamedColor[][] = [THEME_BASE];
  const variants = (c: NamedColor): NamedColor[] => {
    if (c.value === "#ffffff")
      return [5, 15, 25, 35, 50].map((p) => ({ name: `White, darker ${p}%`, value: mix(c.value, 0, p / 100) }));
    if (c.value === "#000000")
      return [50, 35, 25, 15, 5].map((p) => ({ name: `Black, lighter ${p}%`, value: mix(c.value, 255, p / 100) }));
    return [
      ...[80, 60, 40].map((p) => ({ name: `${c.name}, lighter ${p}%`, value: mix(c.value, 255, p / 100) })),
      ...[25, 50].map((p) => ({ name: `${c.name}, darker ${p}%`, value: mix(c.value, 0, p / 100) })),
    ];
  };
  const cols = THEME_BASE.map(variants);
  for (let r = 0; r < 5; r++) rows.push(cols.map((col) => col[r]));
  return rows;
})();

export const STANDARD_COLORS: NamedColor[] = [
  { name: "Dark red", value: "#b91c1c" },
  { name: "Red", value: "#dc2626" },
  { name: "Orange", value: "#ea580c" },
  { name: "Yellow", value: "#eab308" },
  { name: "Light green", value: "#84cc16" },
  { name: "Green", value: "#16a34a" },
  { name: "Light blue", value: "#0ea5e9" },
  { name: "Blue", value: "#2563eb" },
  { name: "Dark blue", value: "#1e3a8a" },
  { name: "Purple", value: "#7e22ce" },
];

export const HIGHLIGHT_COLORS: NamedColor[] = [
  { name: "Yellow", value: "#fef08a" },
  { name: "Green", value: "#bbf7d0" },
  { name: "Blue", value: "#bfdbfe" },
  { name: "Pink", value: "#fbcfe8" },
  { name: "Orange", value: "#fed7aa" },
  { name: "Lavender", value: "#e9d5ff" },
  { name: "Mint", value: "#99f6e4" },
  { name: "Peach", value: "#fecaca" },
  { name: "Sand", value: "#e7e5e4" },
  { name: "Lime", value: "#d9f99d" },
  { name: "Bright yellow", value: "#facc15" },
  { name: "Bright green", value: "#4ade80" },
  { name: "Turquoise", value: "#22d3ee" },
  { name: "Magenta", value: "#e879f9" },
  { name: "Gray", value: "#9ca3af" },
];

export const DEFAULT_TEXT_COLOR = "#dc2626";
export const DEFAULT_HIGHLIGHT = HIGHLIGHT_COLORS[0].value;

// ─── Font sizes ─────────────────────────────────────────────────────────────
export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 60, 72] as const;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 72;

/** "18px" (or 18) → "18px" when it is a whole size in range, else null. */
export function fontSizeValue(v: unknown): string | null {
  const m = typeof v === "number" ? [String(v), String(v)] : /^\s*(\d{1,3})(?:px)?\s*$/.exec(typeof v === "string" ? v : "");
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= MIN_FONT_SIZE && n <= MAX_FONT_SIZE ? `${n}px` : null;
}

// ─── Fonts ──────────────────────────────────────────────────────────────────
/** `value` is the CSS font-family stored in the note (fonts are loaded in the root layout). */
export const FONTS = [
  { name: "Lora", label: "Lora (serif)", value: "Lora, serif" },
  { name: "Merriweather", label: "Merriweather (classic)", value: "Merriweather, serif" },
  { name: "Roboto Slab", label: "Roboto Slab", value: "'Roboto Slab', serif" },
  { name: "Nunito", label: "Nunito (rounded)", value: "Nunito, sans-serif" },
  { name: "Caveat", label: "Caveat (handwriting)", value: "Caveat, cursive" },
] as const;

export const fontValue = (v: unknown): string | null =>
  typeof v === "string" ? (FONTS.find((f) => f.value === v.trim() || f.value.replace(/'/g, '"') === v.trim())?.value ?? null) : null;
