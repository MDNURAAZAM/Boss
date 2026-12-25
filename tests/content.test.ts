import { describe, expect, it } from "vitest";
import {
  ContentError,
  countWords,
  docToPlainText,
  removeImageFromDoc,
  sanitizeDoc,
  type JSONContent,
} from "@/lib/content";

const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const t = (text: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text, marks });
const IMG = "/api/images/cm0abcdefghijklmnopqrstuv";

describe("sanitizeDoc", () => {
  it("keeps center/right/justify alignment on paragraphs and headings only", () => {
    const out = sanitizeDoc(
      doc(
        { type: "paragraph", attrs: { textAlign: "center" }, content: [t("a")] },
        { type: "paragraph", attrs: { textAlign: "left" }, content: [t("b")] },
        { type: "paragraph", attrs: { textAlign: "expression(x)" }, content: [t("c")] },
        { type: "heading", attrs: { level: 2, textAlign: "justify" }, content: [t("d")] },
      ),
    );
    expect(out.content!.map((n) => n.attrs ?? null)).toEqual([{ textAlign: "center" }, null, null, { level: 2, textAlign: "justify" }]);
  });

  it("keeps hex colours, listed fonts, sizes 8–72px and highlights; drops anything else", () => {
    const out = sanitizeDoc(
      doc(
        p(
          t("red serif", [{ type: "textStyle", attrs: { color: "#DC2626", fontFamily: "Lora, serif", fontSize: "99px" } }]),
          t("slab", [{ type: "textStyle", attrs: { fontFamily: '"Roboto Slab", serif' } }]),
          t("evil", [{ type: "textStyle", attrs: { color: "red; background:url(x)", fontFamily: "Comic Sans MS" } }]),
          t("marked", [{ type: "highlight", attrs: { color: "#BBF7D0" } }]),
          t("odd mark", [{ type: "highlight", attrs: { color: "expression(alert(1))" } }]),
          t("custom", [{ type: "textStyle", attrs: { color: "#123ABC", fontSize: "18px" } }]),
          t("tiny", [{ type: "textStyle", attrs: { fontSize: "4px" } }]),
        ),
      ),
    );
    const marks = out.content![0].content!.map((n) => n.marks);
    expect(marks[0]).toEqual([{ type: "textStyle", attrs: { color: "#dc2626", fontFamily: "Lora, serif" } }]);
    expect(marks[1]).toEqual([{ type: "textStyle", attrs: { fontFamily: "'Roboto Slab', serif" } }]);
    expect(marks[2]).toBeUndefined();
    expect(marks[3]).toEqual([{ type: "highlight", attrs: { color: "#bbf7d0" } }]);
    expect(marks[4]).toEqual([{ type: "highlight", attrs: { color: "#fef08a" } }]);
    expect(marks[5]).toEqual([{ type: "textStyle", attrs: { color: "#123abc", fontSize: "18px" } }]);
    expect(marks[6]).toBeUndefined();
  });

  it("keeps allowed structure intact", () => {
    const input = doc(
      { type: "heading", attrs: { level: 2 }, content: [t("Title")] },
      p(t("bold", [{ type: "bold" }]), t(" and "), t("code", [{ type: "code" }])),
      { type: "codeBlock", attrs: { language: "python" }, content: [t("print('hi')")] },
      { type: "bulletList", content: [{ type: "listItem", content: [p(t("item"))] }] },
    );
    expect(sanitizeDoc(input)).toEqual(input);
  });

  it("drops unknown node types and marks", () => {
    const out = sanitizeDoc(
      doc(
        { type: "script", content: [t("alert(1)")] },
        { type: "iframe", attrs: { src: "https://evil.example" } },
        p(t("x", [{ type: "bold" }, { type: "onclick" }, { type: "textStyle", attrs: { color: "red" } }])),
      ),
    );
    expect(out).toEqual(doc(p(t("x", [{ type: "bold" }]))));
  });

  it("removes javascript:, data: and protocol-relative links but keeps safe ones", () => {
    const link = (href: string) => p(t("l", [{ type: "link", attrs: { href, onclick: "x()" } }]));
    const out = sanitizeDoc(
      doc(
        link("javascript:alert(1)"),
        link("JaVaScRiPt:alert(1)"),
        link("data:text/html,<script>alert(1)</script>"),
        link("//evil.example/x"),
        link("vbscript:msgbox"),
        link("https://example.com/a?b=1"),
        link("/folders/abc"),
        link("mailto:me@example.com"),
      ),
    );
    const hrefs = out.content!.map((n) => n.content?.[0].marks?.[0]?.attrs?.href ?? null);
    expect(hrefs).toEqual([null, null, null, null, null, "https://example.com/a?b=1", "/folders/abc", "mailto:me@example.com"]);
    // Attributes are rebuilt: only href/target/rel survive.
    expect(out.content![5].content![0].marks![0].attrs).toEqual({
      href: "https://example.com/a?b=1",
      target: "_blank",
      rel: "noopener noreferrer nofollow",
    });
  });

  it("only allows images served by the app's own image proxy", () => {
    const img = (src: string) => ({ type: "image", attrs: { src, alt: "a", onerror: "alert(1)" } });
    const out = sanitizeDoc(
      doc(img("https://evil.example/x.png"), img("javascript:alert(1)"), img("data:image/svg+xml;base64,AAA"), img("/api/images/../etc"), img(IMG)),
    );
    expect(out.content).toHaveLength(1);
    expect(out.content![0].attrs).toEqual({ src: IMG, alt: "a", title: null, width: null, height: null, widthPercent: null, align: null, caption: null });
  });

  it("keeps a valid image display width and drops out-of-range ones", () => {
    const img = (widthPercent: unknown) => ({ type: "image", attrs: { src: IMG, widthPercent } });
    const out = sanitizeDoc(doc(img(50), img(5), img(150), img(33.5), img("75")));
    expect(out.content!.map((n) => n.attrs?.widthPercent)).toEqual([50, null, null, null, 75]);
  });

  it("keeps a trimmed, length-limited caption and indexes it for search", () => {
    const out = sanitizeDoc(doc({ type: "image", attrs: { src: IMG, caption: "  Brachial plexus <b>roots</b>  " } }, { type: "image", attrs: { src: IMG, caption: "x".repeat(400) } }, { type: "image", attrs: { src: IMG, caption: "   " } }));
    expect(out.content![0].attrs?.caption).toBe("Brachial plexus <b>roots</b>"); // plain text; React escapes it
    expect((out.content![1].attrs?.caption as string).length).toBe(300);
    expect(out.content![2].attrs?.caption).toBeNull();
    expect(docToPlainText(out)).toContain("Brachial plexus");
  });

  it("keeps left/right image alignment and drops anything else", () => {
    const img = (align: unknown) => ({ type: "image", attrs: { src: IMG, align } });
    const out = sanitizeDoc(doc(img("left"), img("right"), img("center"), img("float:left;position:fixed"), img(1)));
    expect(out.content!.map((n) => n.attrs?.align)).toEqual(["left", "right", null, null, null]);
  });

  it("clamps heading levels and strips marks inside code blocks", () => {
    const out = sanitizeDoc(
      doc(
        { type: "heading", attrs: { level: 9 }, content: [t("h")] },
        { type: "codeBlock", attrs: { language: "<script>" }, content: [t("a", [{ type: "bold" }]), t("b")] },
      ),
    );
    expect(out.content![0].attrs).toEqual({ level: 2 });
    expect(out.content![1]).toEqual({ type: "codeBlock", attrs: { language: null }, content: [t("ab")] });
  });

  it("rejects non-documents and abusive nesting", () => {
    expect(() => sanitizeDoc({ type: "paragraph" })).toThrow(ContentError);
    expect(() => sanitizeDoc("<p>hi</p>")).toThrow(ContentError);
    let deep: JSONContent = t("x");
    for (let i = 0; i < 100; i++) deep = { type: "blockquote", content: [deep] };
    expect(() => sanitizeDoc(doc(deep))).toThrow(/nested too deeply/);
  });

  it("returns an empty doc for null", () => {
    expect(sanitizeDoc(null)).toEqual({ type: "doc", content: [] });
  });
});

describe("plain text + word count", () => {
  it("extracts text including code and table cells", () => {
    const text = docToPlainText(
      doc(
        { type: "heading", attrs: { level: 1 }, content: [t("Closures")] },
        p(t("A function "), t("remembers", [{ type: "bold" }])),
        { type: "codeBlock", attrs: { language: "javascript" }, content: [t("const add = (a) => a + 1;")] },
        {
          type: "table",
          content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p(t("cell1"))] }, { type: "tableCell", content: [p(t("cell2"))] }] }],
        },
      ),
    );
    expect(text).toContain("Closures");
    expect(text).toContain("A function remembers");
    expect(text).toContain("const add = (a) => a + 1;");
    expect(text).toMatch(/cell1\s+cell2/);
  });

  it("counts words", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("Hello, world! It's 2026.")).toBe(4);
    expect(countWords("über naïve café")).toBe(3);
  });
});

describe("removeImageFromDoc", () => {
  it("removes every reference to an image", () => {
    const input = doc(p(t("a")), { type: "image", attrs: { src: IMG } }, { type: "blockquote", content: [{ type: "image", attrs: { src: IMG } }] });
    const { doc: out, changed } = removeImageFromDoc(input, IMG);
    expect(changed).toBe(true);
    expect(JSON.stringify(out)).not.toContain(IMG);
    expect(removeImageFromDoc(out, IMG).changed).toBe(false);
  });
});
