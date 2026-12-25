/**
 * TipTap document validation, sanitisation and plain-text extraction.
 *
 * Every document submitted by the client is rebuilt from scratch using an
 * allow-list of node types, mark types and attributes. Anything unknown is
 * dropped, so stored content can never carry script URLs, event handlers,
 * raw HTML or foreign image hosts. This module is pure (no server deps) so it
 * is unit-tested and can also be used in the browser (word counts).
 */
import { DEFAULT_HIGHLIGHT, fontSizeValue, fontValue, hexColor } from "./text-styles";

export type JSONContent = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

export const EMPTY_DOC: JSONContent = { type: "doc", content: [] };

export const CODE_LANGUAGES = [
  { value: "plaintext", label: "Plain text" },
  { value: "javascript", label: "JavaScript" },
  { value: "typescript", label: "TypeScript" },
  { value: "python", label: "Python" },
  { value: "xml", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "sql", label: "SQL" },
  { value: "json", label: "JSON" },
  { value: "bash", label: "Bash" },
  { value: "java", label: "Java" },
  { value: "csharp", label: "C#" },
  { value: "cpp", label: "C++" },
  { value: "go", label: "Go" },
  { value: "rust", label: "Rust" },
  { value: "php", label: "PHP" },
  { value: "yaml", label: "YAML" },
  { value: "markdown", label: "Markdown" },
] as const;

const LANGUAGE_SET = new Set<string>(CODE_LANGUAGES.map((l) => l.value));
export const languageLabel = (lang?: string | null) =>
  CODE_LANGUAGES.find((l) => l.value === lang)?.label ?? (lang || "Plain text");

const MAX_DEPTH = 40;
const MAX_NODES = 50_000;
const MAX_TEXT = 200_000;
export const MAX_DOC_BYTES = 2_000_000;

/** Same-origin image proxy URLs only (images live in private object storage). */
export const IMAGE_SRC_RE = /^\/api\/images\/[a-z0-9]{20,40}$/;

export class ContentError extends Error {}

function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (href.length === 0 || href.length > 2048) return null;
  if (href.startsWith("/") && !href.startsWith("//")) return href; // same-origin path
  if (href.startsWith("#")) return href;
  try {
    const url = new URL(href);
    if (["http:", "https:", "mailto:"].includes(url.protocol)) return url.toString();
  } catch {
    /* invalid URL */
  }
  return null;
}

const int = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" ? v.slice(0, max) : null;

type MarkOut = NonNullable<JSONContent["marks"]>[number];

/** Paragraph/heading alignment; left is the default and is not stored. */
const TEXT_ALIGNS = new Set(["center", "right", "justify"]);

function sanitizeMarks(marks: unknown): MarkOut[] | undefined {
  if (!Array.isArray(marks)) return undefined;
  const out: MarkOut[] = [];
  const seen = new Set<string>();
  for (const m of marks) {
    if (!m || typeof m !== "object") continue;
    const type = (m as MarkOut).type;
    if (seen.has(type)) continue;
    switch (type) {
      case "bold":
      case "italic":
      case "underline":
      case "strike":
      case "code":
        out.push({ type });
        seen.add(type);
        break;
      case "textStyle": {
        // Colour (#rrggbb only), font family (fixed list) and size (whole px, 8–72).
        const a = (m as MarkOut).attrs ?? {};
        const attrs: Record<string, string> = {};
        const color = hexColor(a.color);
        if (color) attrs.color = color;
        const font = fontValue(a.fontFamily);
        if (font) attrs.fontFamily = font;
        const size = fontSizeValue(a.fontSize);
        if (size) attrs.fontSize = size;
        if (!Object.keys(attrs).length) break;
        out.push({ type, attrs });
        seen.add(type);
        break;
      }
      case "highlight": {
        out.push({ type, attrs: { color: hexColor((m as MarkOut).attrs?.color) ?? DEFAULT_HIGHLIGHT } });
        seen.add(type);
        break;
      }
      case "link": {
        const href = safeHref((m as MarkOut).attrs?.href);
        if (!href) break;
        out.push({
          type,
          attrs: { href, target: "_blank", rel: "noopener noreferrer nofollow" },
        });
        seen.add(type);
        break;
      }
    }
  }
  return out.length ? out : undefined;
}

type Ctx = { nodes: number; text: number };

function sanitizeChildren(children: unknown, depth: number, ctx: Ctx): JSONContent[] | undefined {
  if (!Array.isArray(children)) return undefined;
  const out: JSONContent[] = [];
  for (const child of children) {
    const clean = sanitizeNode(child, depth + 1, ctx);
    if (clean) out.push(clean);
  }
  return out;
}

function sanitizeNode(node: unknown, depth: number, ctx: Ctx): JSONContent | null {
  if (!node || typeof node !== "object") return null;
  if (depth > MAX_DEPTH) throw new ContentError("Document is nested too deeply.");
  if (++ctx.nodes > MAX_NODES) throw new ContentError("Document is too large.");

  const n = node as JSONContent;
  const a = n.attrs ?? {};
  const kids = () => sanitizeChildren(n.content, depth, ctx);
  const withKids = (base: JSONContent): JSONContent => {
    const content = kids();
    return content && content.length ? { ...base, content } : base;
  };

  switch (n.type) {
    case "text": {
      if (typeof n.text !== "string" || n.text.length === 0) return null;
      ctx.text += n.text.length;
      if (ctx.text > MAX_TEXT) throw new ContentError("Document has too much text.");
      const marks = sanitizeMarks(n.marks);
      return marks ? { type: "text", text: n.text, marks } : { type: "text", text: n.text };
    }
    case "paragraph": {
      const textAlign = TEXT_ALIGNS.has(a.textAlign as string) ? (a.textAlign as string) : null;
      return withKids(textAlign ? { type: "paragraph", attrs: { textAlign } } : { type: "paragraph" });
    }
    case "blockquote":
    case "bulletList":
    case "listItem":
    case "tableRow":
      return withKids({ type: n.type });
    case "hardBreak":
    case "horizontalRule":
      return { type: n.type };
    case "heading":
      return withKids({
        type: "heading",
        attrs: {
          level: int(a.level, 1, 3) ?? 2,
          ...(TEXT_ALIGNS.has(a.textAlign as string) ? { textAlign: a.textAlign as string } : {}),
        },
      });
    case "orderedList":
      return withKids({ type: "orderedList", attrs: { start: int(a.start, 0, 100_000) ?? 1 } });
    case "codeBlock": {
      const lang = typeof a.language === "string" && LANGUAGE_SET.has(a.language) ? a.language : null;
      // Code blocks may only contain plain text (no marks).
      const text = (Array.isArray(n.content) ? n.content : [])
        .map((c) => (c && typeof c === "object" && typeof c.text === "string" ? c.text : ""))
        .join("");
      ctx.text += text.length;
      if (ctx.text > MAX_TEXT) throw new ContentError("Document has too much text.");
      return text
        ? { type: "codeBlock", attrs: { language: lang }, content: [{ type: "text", text }] }
        : { type: "codeBlock", attrs: { language: lang } };
    }
    case "image": {
      const src = typeof a.src === "string" && IMAGE_SRC_RE.test(a.src) ? a.src : null;
      if (!src) return null;
      return {
        type: "image",
        attrs: {
          src,
          alt: str(a.alt, 300),
          title: str(a.title, 300),
          width: int(a.width, 1, 10_000),
          height: int(a.height, 1, 10_000),
          // Display width as a % of the note column (null = natural size, capped at 100%).
          widthPercent: int(a.widthPercent, 10, 100),
          align: a.align === "left" || a.align === "right" ? a.align : null,
          caption: str(a.caption, 300)?.trim() || null,
        },
      };
    }
    case "table":
      return withKids({ type: "table" });
    case "tableHeader":
    case "tableCell": {
      const colwidth = Array.isArray(a.colwidth)
        ? a.colwidth.map((w) => int(w, 1, 5000)).filter((w): w is number => w !== null)
        : null;
      return withKids({
        type: n.type,
        attrs: {
          colspan: int(a.colspan, 1, 50) ?? 1,
          rowspan: int(a.rowspan, 1, 50) ?? 1,
          colwidth: colwidth && colwidth.length ? colwidth : null,
        },
      });
    }
    default:
      return null; // unknown node types are dropped
  }
}

/** Validates and rebuilds a TipTap document. Throws ContentError on abuse. */
export function sanitizeDoc(input: unknown): JSONContent {
  if (input === null || input === undefined) return EMPTY_DOC;
  const size = JSON.stringify(input).length;
  if (size > MAX_DOC_BYTES) throw new ContentError("Document is too large.");
  if (typeof input !== "object" || (input as JSONContent).type !== "doc") {
    throw new ContentError("Invalid document.");
  }
  const ctx: Ctx = { nodes: 0, text: 0 };
  const content = sanitizeChildren((input as JSONContent).content, 0, ctx) ?? [];
  return { type: "doc", content };
}

const BLOCK_TYPES = new Set([
  "paragraph", "heading", "blockquote", "codeBlock", "listItem", "tableRow", "horizontalRule", "image",
]);

/** Plain-text projection used for search indexing, snippets and word counts. */
export function docToPlainText(doc: JSONContent | null | undefined): string {
  const parts: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === "text" && node.text) parts.push(node.text);
    else if (node.type === "hardBreak") parts.push("\n");
    else if (node.type === "image" && typeof node.attrs?.caption === "string") parts.push(node.attrs.caption);
    else if (node.type === "tableCell" || node.type === "tableHeader") parts.push(" ");
    node.content?.forEach(walk);
    if (node.type && BLOCK_TYPES.has(node.type)) parts.push("\n");
  };
  if (doc) walk(doc);
  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function countWords(text: string): number {
  const m = text.match(/[\p{L}\p{N}_'’-]+/gu);
  return m ? m.length : 0;
}

/** Removes every image node pointing at the given src (used when an image is deleted). */
export function removeImageFromDoc(doc: JSONContent, src: string): { doc: JSONContent; changed: boolean } {
  let changed = false;
  const walk = (node: JSONContent): JSONContent | null => {
    if (node.type === "image" && node.attrs?.src === src) {
      changed = true;
      return null;
    }
    if (!node.content) return node;
    return { ...node, content: node.content.map(walk).filter((n): n is JSONContent => n !== null) };
  };
  const result = walk(doc) ?? EMPTY_DOC;
  return { doc: result, changed };
}
