"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CloudOff,
  GripVertical,
  Loader2,
  MoreHorizontal,
  Move,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/confirm-dialog";
import { FolderPicker } from "@/components/folders/folder-picker";
import { TopicEditor } from "@/components/editor/topic-editor";
import { TopicViewer } from "@/components/editor/topic-viewer";
import { ImageEditContext, type ImageEditContextValue } from "@/components/editor/image-edit-context";
import { ImageUploadDialog } from "@/components/topics/image-upload-dialog";
import { deleteTopic, getTopicForEdit, moveTopic, recordTopicView } from "@/actions/topics";
import { deleteImage } from "@/actions/images";
import { useOnline } from "@/hooks/use-online";
import { useTopicAutosave, type SaveStatus } from "@/hooks/use-topic-autosave";
import type { JSONContent } from "@/lib/content";
import type { FlatFolder } from "@/lib/folder-tree";
import type { UploadedImage } from "@/lib/upload-client";
import { cn } from "@/lib/utils";

export type TopicData = {
  id: string;
  title: string;
  content: JSONContent;
  version: number;
  updatedAt: string;
  wordCount: number;
};

type Props = {
  topic: TopicData;
  folderId: string;
  open: boolean;
  onToggle: () => void;
  isAdmin: boolean;
  folders: FlatFolder[];
  highlight?: boolean;
  onRemoved: (id: string) => void;
  dragHandle?: React.HTMLAttributes<HTMLButtonElement> & { ref?: (el: HTMLElement | null) => void };
};

export function TopicItem({ topic, folderId, open, onToggle, isAdmin, folders, highlight, onRemoved, dragHandle }: Props) {
  const online = useOnline();
  const confirm = useConfirm();
  const [title, setTitle] = useState(topic.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState<JSONContent>(topic.content);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[] | undefined>();
  const [moveOpen, setMoveOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const editorRef = useRef<Editor | null>(null);
  // The note as it was when "Edit" was clicked, so Cancel can put it back in one step.
  const snapshotRef = useRef<JSONContent | null>(null);
  const viewed = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const save = useTopicAutosave({
    topicId: topic.id,
    initialVersion: topic.version,
    initialTitle: topic.title,
    initialContent: topic.content,
  });


  // "Recently opened" tracking – once per mount when first expanded.
  useEffect(() => {
    if (open && !viewed.current && online) {
      viewed.current = true;
      void recordTopicView(topic.id);
    }
  }, [open, online, topic.id]);

  useEffect(() => {
    if (highlight && rootRef.current) {
      rootRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [highlight]);

  const deleteNoteImage = useCallback(
    async (src: string) => {
      const id = src.split("/").pop() ?? "";
      const ok = await confirm({
        title: "Delete this image?",
        description: "It will be removed from the note and permanently deleted. This cannot be undone.",
        confirmLabel: "Delete image",
        destructive: true,
      });
      if (!ok) return;
      const res = await deleteImage({ id });
      // NOT_FOUND: already gone on the server (e.g. a broken reference) – still drop it from the note.
      if (!res.ok && res.code !== "NOT_FOUND") return void toast.error(res.error);
      // The server removed the node and bumped the version: adopt that first.
      if (res.ok && res.data.updated) {
        save.adoptServerState({ version: res.data.updated.version, content: res.data.updated.content });
      }
      // Remove it locally outside the undo history, so Ctrl+Z can't bring back a dead image.
      const editor = editorRef.current;
      if (editor) {
        editor.storage.image.deleted.add(src);
        const positions: { from: number; to: number }[] = [];
        editor.state.doc.descendants((n, pos) => {
          if (n.type.name === "image" && n.attrs.src === src) positions.push({ from: pos, to: pos + n.nodeSize });
        });
        if (positions.length) {
          const tr = editor.state.tr;
          for (const p of positions.reverse()) tr.delete(p.from, p.to);
          editor.view.dispatch(tr.setMeta("addToHistory", false));
        }
      }
      toast.success("Image deleted");
    },
    [confirm, save],
  );

  const imageEdit = useMemo<ImageEditContextValue>(
    () => ({ topicId: topic.id, onDelete: deleteNoteImage }),
    [topic.id, deleteNoteImage],
  );

  const canEdit = isAdmin && online;
  const editMode = canEdit && editing;

  const startEditing = () => {
    if (!open) onToggle();
    snapshotRef.current = (editorRef.current?.getJSON() as JSONContent | undefined) ?? content;
    setEditing(true);
    // Focus once the editor has switched to editable.
    requestAnimationFrame(() => editorRef.current?.commands.focus("end"));
  };
  const stopEditing = () => {
    setEditing(false);
    snapshotRef.current = null;
    save.retry(); // flush pending changes now instead of waiting for the debounce
  };

  /** Cancel: undo every change made since "Edit" was clicked (saved straight away). */
  const cancelEditing = async () => {
    const editor = editorRef.current;
    const snapshot = snapshotRef.current;
    if (!editor || !snapshot || JSON.stringify(editor.getJSON()) === JSON.stringify(snapshot)) {
      setEditing(false);
      snapshotRef.current = null;
      return;
    }
    const ok = await confirm({
      title: "Discard your changes?",
      description:
        "The note goes back to how it was when you clicked Edit. Images you deleted while editing cannot be restored.",
      confirmLabel: "Discard changes",
      destructive: true,
    });
    if (!ok) return;
    editor.commands.setContent(snapshot, { emitUpdate: true });
    stopEditing();
    toast.success("Changes discarded");
  };

  const onContentChange = useCallback(
    (doc: JSONContent) => {
      setContent(doc);
      save.queue({ content: doc });
    },
    [save],
  );

  const onEditorReady = useCallback((e: Editor | null) => {
    editorRef.current = e;
  }, []);

  const insertImages = (imgs: UploadedImage[]) => {
    const editor = editorRef.current;
    if (!editor) return;
    const nodes = imgs.map((img) => ({
      type: "image",
      attrs: { src: img.url, alt: img.fileName, width: img.width, height: img.height },
    }));
    // With an image (node) selected, insert after it instead of replacing it.
    const { selection } = editor.state;
    if (selection instanceof NodeSelection) editor.chain().focus().insertContentAt(selection.to, nodes).run();
    else editor.chain().focus().insertContent(nodes).run();
  };

  const commitTitle = (value: string) => {
    const v = value.trim();
    if (!v) {
      setTitle(topic.title);
      return;
    }
    setTitle(v);
    save.queue({ title: v });
  };

  // ─── Conflict resolution ─────────────────────────────────────────────────
  const loadLatest = async () => {
    const res = await getTopicForEdit(topic.id);
    if (!res.ok) {
      if (res.code === "NOT_FOUND") onRemoved(topic.id);
      return void toast.error(res.error);
    }
    setTitle(res.data.title);
    setContent(res.data.content);
    save.adoptServerState(res.data, { discardPending: true });
    setEditorKey((k) => k + 1); // remount editor with the server copy
    toast.success("Loaded the latest version");
  };

  const overwrite = async () => {
    const res = await getTopicForEdit(topic.id);
    if (!res.ok) return void toast.error(res.error);
    save.adoptServerState({ version: res.data.version });
    save.queue({ title, content: (editorRef.current?.getJSON() as JSONContent) ?? content });
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${title}”?`,
      description: "The topic, its notes and all of its images will be permanently deleted.",
      confirmLabel: "Delete topic",
      destructive: true,
    });
    if (!ok) return;
    const res = await deleteTopic({ id: topic.id });
    if (!res.ok) return void toast.error(res.error);
    toast.success("Topic deleted");
    onRemoved(topic.id);
  };

  return (
    <div
      ref={rootRef}
      id={`topic-${topic.id}`}
      className={cn(
        "scroll-mt-20 rounded-xl border bg-card transition-shadow",
        open && "shadow-sm",
        highlight && "topic-flash",
      )}
    >
      {/* Header */}
      <div
        className={cn(
          // Sticky under the 3.5rem top bar while its (open) topic is on screen; opaque so text scrolls underneath.
          "sticky top-14 z-20 flex h-13 items-center gap-1 rounded-xl px-2 transition-colors sm:px-3",
          "bg-[color-mix(in_oklch,var(--brand)_4.5%,var(--card))] hover:bg-[color-mix(in_oklch,var(--brand)_8%,var(--card))]",
          open && "rounded-b-none bg-[color-mix(in_oklch,var(--brand)_8%,var(--card))]",
        )}
      >
        {isAdmin && dragHandle && (
          <button
            type="button"
            aria-label="Drag to reorder"
            className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 hover:bg-muted hover:text-foreground active:cursor-grabbing"
            {...dragHandle}
          >
            <GripVertical className="size-4" />
          </button>
        )}
        {editingTitle ? (
          <input
            autoFocus
            defaultValue={title}
            maxLength={200}
            aria-label="Topic title"
            onBlur={(e) => {
              commitTitle(e.target.value);
              setEditingTitle(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setEditingTitle(false);
            }}
            className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              if (open && editing) stopEditing();
              onToggle();
            }}
            onDoubleClick={() => canEdit && setEditingTitle(true)}
            aria-expanded={open}
            aria-controls={`topic-body-${topic.id}`}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
              <ChevronRight className={cn("size-4 transition-transform duration-200", open && "rotate-90")} />
            </span>
            <span className="min-w-0 flex-1 truncate py-1 text-base leading-snug font-semibold tracking-tight text-foreground sm:text-[17px]">
              {title}
            </span>
          </button>
        )}
        {isAdmin && <SaveIndicator status={save.status} error={save.error} onRetry={save.retry} />}
        {isAdmin &&
          (editMode ? (
            <span className="flex items-center gap-1">
              <Button size="xs" variant="ghost" onClick={() => void cancelEditing()} aria-label={`Cancel editing ${title}`} title="Undo all changes since you clicked Edit">
                <X /> Cancel
              </Button>
              <Button size="xs" onClick={stopEditing} aria-label={`Save ${title}`}>
                <Check /> Save
              </Button>
            </span>
          ) : (
            <Button variant="ghost" size="icon-sm" onClick={startEditing} disabled={!online} aria-label={`Edit ${title}`} title="Edit">
              <Pencil />
            </Button>
          ))}
        {isAdmin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`} disabled={!online}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onSelect={() => setEditingTitle(true)}>
                <Pencil /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setMoveOpen(true)}>
                <Move /> Move to folder…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={remove}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Body */}
      {open && (
        <div id={`topic-body-${topic.id}`} className="animate-in fade-in-0 slide-in-from-top-1 border-t duration-200">
          {isAdmin && save.status === "conflict" && (
            <Banner tone="warn" icon={AlertTriangle} text={save.error ?? "This topic was changed elsewhere."}>
              <Button size="xs" variant="outline" onClick={loadLatest}>
                Load latest
              </Button>
              <Button size="xs" variant="ghost" onClick={overwrite}>
                Keep mine
              </Button>
            </Banner>
          )}
          {isAdmin && save.status === "error" && (
            <Banner tone="error" icon={AlertTriangle} text={`Not saved: ${save.error ?? "unknown error"}`}>
              <Button size="xs" variant="outline" onClick={save.retry}>
                <RefreshCw /> Retry now
              </Button>
            </Banner>
          )}
          {isAdmin && !online && (
            <Banner tone="info" icon={CloudOff} text="You're offline. Editing is paused; unsaved changes will be saved when you reconnect." />
          )}

          {isAdmin ? (
            <ImageEditContext.Provider value={imageEdit}>
              <TopicEditor
                key={editorKey}
                initialContent={content}
                editable={editMode}
                showToolbar={editMode}
                onChange={onContentChange}
                onReady={onEditorReady}
                onSaveNow={save.retry}
                onImageFiles={(files) => {
                  setUploadFiles(files ?? undefined);
                  setUploadOpen(true);
                }}
              />
            </ImageEditContext.Provider>
          ) : (
            <div className="px-4 py-3 sm:px-5">
              <TopicViewer content={content} />
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <>
          <ImageUploadDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            topicId={topic.id}
            initialFiles={uploadFiles}
            onUploaded={insertImages}
          />
          <MoveTopicDialog
            open={moveOpen}
            onOpenChange={setMoveOpen}
            folders={folders}
            currentFolderId={folderId}
            title={title}
            onMove={async (target) => {
              const res = await moveTopic({ id: topic.id, folderId: target });
              if (!res.ok) return void toast.error(res.error);
              toast.success("Topic moved");
              onRemoved(topic.id);
            }}
          />
        </>
      )}
    </div>
  );
}

function SaveIndicator({ status, error, onRetry }: { status: SaveStatus; error: string | null; onRetry: () => void }) {
  const base = "flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs";
  switch (status) {
    case "pending":
    case "saving":
      return (
        <span className={cn(base, "text-muted-foreground")} role="status" aria-live="polite">
          <Loader2 className="size-3 animate-spin" /> <span className="hidden sm:inline">Saving…</span>
        </span>
      );
    case "saved":
      return (
        <span className={cn(base, "text-emerald-600 dark:text-emerald-400")} role="status" aria-live="polite">
          <Check className="size-3" /> <span className="hidden sm:inline">Saved</span>
        </span>
      );
    case "error":
      return (
        <button type="button" onClick={onRetry} title={error ?? undefined} className={cn(base, "bg-destructive/10 text-destructive hover:bg-destructive/20")}>
          <AlertTriangle className="size-3" /> Retry
        </button>
      );
    case "conflict":
      return (
        <span className={cn(base, "bg-amber-500/15 text-amber-700 dark:text-amber-400")} role="status">
          <AlertTriangle className="size-3" /> Conflict
        </span>
      );
    case "offline":
      return (
        <span className={cn(base, "bg-muted text-muted-foreground")} role="status">
          <CloudOff className="size-3" /> <span className="hidden sm:inline">Waiting</span>
        </span>
      );
    default:
      return null;
  }
}

function Banner({
  tone,
  icon: Icon,
  text,
  children,
}: {
  tone: "warn" | "error" | "info";
  icon: React.ElementType;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm",
        tone === "warn" && "bg-amber-500/10 text-amber-800 dark:text-amber-300",
        tone === "error" && "bg-destructive/10 text-destructive",
        tone === "info" && "bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      {children}
    </div>
  );
}

function MoveTopicDialog({
  open,
  onOpenChange,
  folders,
  currentFolderId,
  title,
  onMove,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  folders: FlatFolder[];
  currentFolderId: string;
  title: string;
  onMove: (folderId: string) => Promise<void>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move “{title}”</DialogTitle>
          <DialogDescription>Choose the folder this topic should live in.</DialogDescription>
        </DialogHeader>
        <FolderPicker
          folders={folders}
          value={target}
          onChange={setTarget}
          allowRoot={false}
          disabledIds={new Set([currentFolderId])}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!target || busy}
            onClick={async () => {
              if (!target) return;
              setBusy(true);
              await onMove(target);
              setBusy(false);
              onOpenChange(false);
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
