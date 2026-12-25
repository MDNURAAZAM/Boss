import { ReactNodeViewRenderer, type Extensions } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { hexColor, textOn } from "@/lib/text-styles";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { Plugin } from "@tiptap/pm/state";
import { common, createLowlight } from "lowlight";
import { CodeBlockView } from "@/components/editor/code-block-view";
import { ImageView } from "@/components/editor/image-view";

// `common` covers JS, TS, Python, HTML/XML, CSS, SQL, JSON, Bash and more.
export const lowlight = createLowlight(common);

const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
}).configure({ lowlight, defaultLanguage: "plaintext", HTMLAttributes: { spellcheck: "false" } });

/** Multicolour highlight that also sets a readable text colour (dark on light marks, white on dark ones). */
const NoteHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-color") || el.style.backgroundColor || null,
        renderHTML: (attrs) => {
          const bg = hexColor(attrs.color);
          if (!bg) return {};
          return { "data-color": bg, style: `background-color: ${bg}; color: ${textOn(bg)}` };
        },
      },
    };
  },
});

/** Image with a display size (widthPercent) and a React view for resize/crop controls. */
const NoteImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      widthPercent: {
        default: null,
        parseHTML: (el) => {
          const n = Number(el.getAttribute("data-width-percent"));
          return Number.isInteger(n) && n >= 10 && n <= 100 ? n : null;
        },
        renderHTML: (attrs) => (attrs.widthPercent ? { "data-width-percent": attrs.widthPercent } : {}),
      },
      // left / right float with text wrapping beside the image; null = centred.
      align: {
        default: null,
        parseHTML: (el) => {
          const a = el.getAttribute("data-align");
          return a === "left" || a === "right" ? a : null;
        },
        renderHTML: (attrs) => (attrs.align ? { "data-align": attrs.align } : {}),
      },
      caption: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-caption"),
        renderHTML: (attrs) => (attrs.caption ? { "data-caption": attrs.caption } : {}),
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
  addStorage() {
    return { deleted: new Set<string>() };
  },
  // Images deleted from storage must never come back (e.g. via undo of an
  // earlier step): any that reappear are removed straight away.
  addProseMirrorPlugins() {
    const deleted = () => this.storage.deleted;
    return [
      new Plugin({
        appendTransaction: (trs, _old, state) => {
          if (!deleted().size || !trs.some((t) => t.docChanged)) return null;
          const ranges: { from: number; to: number }[] = [];
          state.doc.descendants((n, pos) => {
            if (n.type.name === this.name && deleted().has(n.attrs.src)) ranges.push({ from: pos, to: pos + n.nodeSize });
          });
          if (!ranges.length) return null;
          const tr = state.tr;
          for (const r of ranges.reverse()) tr.delete(r.from, r.to);
          return tr.setMeta("addToHistory", false);
        },
      }),
    ];
  },
});

declare module "@tiptap/core" {
  interface Storage {
    image: { deleted: Set<string> };
  }
}

/** One extension set for both editor and read-only viewer, so rendering is identical. */
export function buildExtensions({ editable, placeholder }: { editable: boolean; placeholder?: string }): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false,
      link: {
        openOnClick: !editable,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: "https",
        protocols: ["http", "https", "mailto"],
        HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow" },
        isAllowedUri: (url, ctx) =>
          /^(https?:|mailto:|\/(?!\/)|#)/i.test(url) && ctx.defaultValidate(url),
      },
    }),
    CodeBlock,
    NoteImage.configure({ inline: false, allowBase64: false, HTMLAttributes: { loading: "lazy", decoding: "async" } }),
    TableKit.configure({ table: { resizable: editable, HTMLAttributes: { class: "note-table" } } }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
    NoteHighlight.configure({ multicolor: true }),
    CharacterCount,
    ...(editable && placeholder ? [Placeholder.configure({ placeholder })] : []),
  ];
}
