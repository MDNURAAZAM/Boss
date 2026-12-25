"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { buildExtensions } from "@/components/editor/extensions";
import { EditorToolbar } from "@/components/editor/editor-toolbar";
import { ViewerSkeleton } from "@/components/editor/topic-viewer";
import type { JSONContent } from "@/lib/content";

const isImage = (f: File) => f.type.startsWith("image/");

/** TipTap editor for admins. Emits JSON changes; persistence is handled by the parent. */
export function TopicEditor({
  initialContent,
  editable,
  showToolbar,
  onChange,
  onReady,
  onImageFiles,
  onSaveNow,
}: {
  initialContent: JSONContent;
  editable: boolean;
  /** Formatting toolbar + word count; shown only in edit mode. */
  showToolbar: boolean;
  onChange: (doc: JSONContent) => void;
  onReady?: (editor: Editor | null) => void;
  /** Files pasted/dropped into the editor, or null to open the picker. */
  onImageFiles: (files: File[] | null) => void;
  onSaveNow: () => void;
}) {
  const extensions = useMemo(
    () => buildExtensions({ editable: true, placeholder: "Write your notes… (headings, lists, tables, diagrams)" }),
    [],
  );
  const cb = useRef({ onChange, onImageFiles, onSaveNow });
  useLayoutEffect(() => {
    cb.current = { onChange, onImageFiles, onSaveNow };
  });
  const [words, setWords] = useState(0);

  const editor = useEditor({
    extensions,
    content: initialContent,
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: "note-content min-h-40 px-4 py-3 sm:px-5", "aria-label": "Topic notes", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter(isImage);
        if (!files.length) return false;
        cb.current.onImageFiles(files);
        return true;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []).filter(isImage);
        if (!files.length) return false;
        event.preventDefault();
        cb.current.onImageFiles(files);
        return true;
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          cb.current.onSaveNow();
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: e }) => setWords(e.storage.characterCount.words()),
    onUpdate: ({ editor: e }) => {
      cb.current.onChange(e.getJSON() as JSONContent);
      setWords(e.storage.characterCount.words());
    },
  });

  useEffect(() => {
    onReady?.(editor);
    return () => onReady?.(null);
  }, [editor, onReady]);

  useEffect(() => {
    if (!editor) return;
    if (editor.isEditable !== editable) editor.setEditable(editable, false);
    // useEditor may already have applied the option; either way, send a no-op
    // transaction so node views (images) re-render their edit controls.
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false).setMeta("editableChanged", editable));
  }, [editor, editable]);

  if (!editor) return <div className="px-5 py-4"><ViewerSkeleton /></div>;

  return (
    <div className="relative">
      {showToolbar && <EditorToolbar editor={editor} onImage={() => onImageFiles(null)} />}
      <EditorContent editor={editor} />
      {showToolbar && (
        <div className="flex justify-end border-t px-4 py-1.5 text-xs text-muted-foreground tabular-nums">
          {words.toLocaleString()} {words === 1 ? "word" : "words"}
        </div>
      )}
    </div>
  );
}
