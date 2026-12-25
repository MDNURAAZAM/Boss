"use client";

import { useMemo } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { buildExtensions } from "@/components/editor/extensions";
import type { JSONContent } from "@/lib/content";

/** Read-only rendering of a topic (same schema as the editor, no editing). */
export function TopicViewer({ content }: { content: JSONContent }) {
  const extensions = useMemo(() => buildExtensions({ editable: false }), []);
  const editor = useEditor(
    {
      extensions,
      content,
      editable: false,
      immediatelyRender: false,
      editorProps: { attributes: { class: "note-content", "aria-readonly": "true" } },
    },
    [content],
  );

  const empty = !content.content?.length;
  if (empty) return <p className="text-sm text-muted-foreground italic">This topic has no notes yet.</p>;
  if (!editor) return <ViewerSkeleton />;
  return <EditorContent editor={editor} />;
}

export function ViewerSkeleton() {
  return (
    <div className="space-y-2.5 py-1" aria-hidden>
      <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
      <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
      <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
    </div>
  );
}
