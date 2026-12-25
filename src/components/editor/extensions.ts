import { ReactNodeViewRenderer, type Extensions } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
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
        renderHTML: (attrs) =>
          attrs.widthPercent ? { "data-width-percent": attrs.widthPercent, style: `width:${attrs.widthPercent}%` } : {},
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});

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
    CharacterCount,
    ...(editable && placeholder ? [Placeholder.configure({ placeholder })] : []),
  ];
}
