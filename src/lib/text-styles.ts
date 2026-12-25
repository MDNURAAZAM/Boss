/**
 * The only text colours, highlight colours and fonts notes may use. Shared by
 * the editor toolbar and the server-side sanitizer (anything else is dropped).
 */

export const TEXT_COLORS = [
  { name: "Red", value: "#dc2626" },
  { name: "Orange", value: "#ea580c" },
  { name: "Amber", value: "#b45309" },
  { name: "Green", value: "#16a34a" },
  { name: "Teal", value: "#0d9488" },
  { name: "Blue", value: "#2563eb" },
  { name: "Indigo", value: "#4f46e5" },
  { name: "Purple", value: "#9333ea" },
  { name: "Pink", value: "#db2777" },
  { name: "Gray", value: "#6b7280" },
] as const;

export const HIGHLIGHT_COLORS = [
  { name: "Yellow", value: "#fef08a" },
  { name: "Green", value: "#bbf7d0" },
  { name: "Blue", value: "#bfdbfe" },
  { name: "Pink", value: "#fbcfe8" },
  { name: "Orange", value: "#fed7aa" },
  { name: "Purple", value: "#e9d5ff" },
] as const;

/** `value` is the CSS font-family stored in the note (fonts are loaded in the root layout). */
export const FONTS = [
  { name: "Lora", label: "Lora (serif)", value: "Lora, serif" },
  { name: "Merriweather", label: "Merriweather (classic)", value: "Merriweather, serif" },
  { name: "Roboto Slab", label: "Roboto Slab", value: "'Roboto Slab', serif" },
  { name: "Nunito", label: "Nunito (rounded)", value: "Nunito, sans-serif" },
  { name: "Caveat", label: "Caveat (handwriting)", value: "Caveat, cursive" },
] as const;

const textColorSet = new Set<string>(TEXT_COLORS.map((c) => c.value));
const highlightSet = new Set<string>(HIGHLIGHT_COLORS.map((c) => c.value));

const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

export const isTextColor = (v: unknown): v is string => textColorSet.has(norm(v));
export const isHighlightColor = (v: unknown): v is string => highlightSet.has(norm(v));
export const fontValue = (v: unknown): string | null =>
  typeof v === "string" ? (FONTS.find((f) => f.value === v.trim() || f.value.replace(/'/g, '"') === v.trim())?.value ?? null) : null;
