"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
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
import { ImageGallery } from "@/components/topics/image-gallery";
import { ImageUploadDialog } from "@/components/topics/image-upload-dialog";
import { deleteTopic, getTopicForEdit, moveTopic, recordTopicView } from "@/actions/topics";
import { deleteImage } from "@/actions/images";
import { useOnline } from "@/hooks/use-online";
import { useTopicAutosave, type SaveStatus } from "@/hooks/use-topic-autosave";
import { removeImageFromDoc, type JSONContent } from "@/lib/content";
import type { FlatFolder } from "@/lib/folder-tree";
import { TimeAgo } from "@/components/time-ago";
import type { UploadedImage } from "@/lib/upload-client";
import { cn } from "@/lib/utils";

export type TopicData = {
  id: string;
  title: string;
  content: JSONContent;
  version: number;
  updatedAt: string;
  wordCount: number;
  images: UploadedImage[];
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

function collectImageSrcs(doc: JSONContent | undefined, out = new Set<string>()) {
  if (!doc) return out;
  if (doc.type === "image" && typeof doc.attrs?.src === "string") out.add(doc.attrs.src);
  doc.content?.forEach((c) => collectImageSrcs(c, out));
  return out;
}

export function TopicItem({ topic, folderId, open, onToggle, isAdmin, folders, highlight, onRemoved, dragHandle }: Props) {
  const online = useOnline();
  const confirm = useConfirm();
  const [title, setTitle] = useState(topic.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState<JSONContent>(topic.content);
  const [images, setImages] = useState<UploadedImage[]>(topic.images);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[] | undefined>();
  const [moveOpen, setMoveOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const editorRef = useRef<Editor | null>(null);
  const viewed = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const save = useTopicAutosave({
    topicId: topic.id,
    initialVersion: topic.version,
    initialTitle: topic.title,
    initialContent: topic.content,
  });

  const updatedAt = save.lastSavedAt?.toISOString() ?? topic.updatedAt;
  const [editorReady, setEditorReady] = useState(false);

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

  const imageEdit = useMemo<ImageEditContextValue>(
    () => ({ topicId: topic.id, onImageCreated: (img) => setImages((prev) => [...prev, img]) }),
    [topic.id],
  );

  const inNote = useMemo(() => collectImageSrcs(content), [content]);
  const canEdit = isAdmin && online;
  const editMode = canEdit && editing;

  const startEditing = () => {
    if (!open) onToggle();
    setEditing(true);
    // Focus once the editor has switched to editable.
    requestAnimationFrame(() => editorRef.current?.commands.focus("end"));
  };
  const stopEditing = () => {
    setEditing(false);
    save.retry(); // flush pending changes now instead of waiting for the debounce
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
    setEditorReady(!!e);
  }, []);

  const insertImages = (imgs: UploadedImage[]) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent(
        imgs.map((img) => ({
          type: "image",
          attrs: { src: img.url, alt: img.fileName, width: img.width, height: img.height },
        })),
      )
      .run();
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

  const removeImage = async (img: UploadedImage) => {
    const ok = await confirm({
      title: "Delete this image?",
      description: inNote.has(img.url)
        ? "It will also be removed from the note body. This cannot be undone."
        : "This cannot be undone.",
      confirmLabel: "Delete image",
      destructive: true,
    });
    if (!ok) return;
    const res = await deleteImage({ id: img.id });
    if (!res.ok) return void toast.error(res.error);
    setImages((prev) => prev.filter((i) => i.id !== img.id));
    if (res.data.updated) {
      // The server removed the image node and bumped the version. Remove it
      // locally too (keeping any unsaved local edits), adopt the new version,
      // and re-queue a save only if local content still differs.
      const local = (editorRef.current?.getJSON() as JSONContent | undefined) ?? content;
      const { doc } = removeImageFromDoc(local, img.url);
      save.adoptServerState({ version: res.data.updated.version, content: res.data.updated.content });
      setContent(doc);
      editorRef.current?.commands.setContent(doc, { emitUpdate: false });
      if (JSON.stringify(doc) !== JSON.stringify(res.data.updated.content)) save.queue({ content: doc });
    }
    toast.success("Image deleted");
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
      <div className="flex items-center gap-1 px-2 py-1.5 sm:px-3">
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
            className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-90")} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                Updated <TimeAgo date={updatedAt} />
                {topic.wordCount > 0 && ` · ${topic.wordCount.toLocaleString()} words`}
                {images.length > 0 && ` · ${images.length} image${images.length === 1 ? "" : "s"}`}
              </span>
            </span>
          </button>
        )}
        {isAdmin && <SaveIndicator status={save.status} error={save.error} onRetry={save.retry} />}
        {isAdmin &&
          (editMode ? (
            <Button size="xs" variant="secondary" onClick={stopEditing} aria-label={`Done editing ${title}`}>
              <Check /> Done
            </Button>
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

          <ImageGallery
            images={images}
            inNote={inNote}
            isAdmin={isAdmin}
            canEdit={canEdit}
            onAdd={() => {
              setUploadFiles(undefined);
              setUploadOpen(true);
            }}
            onInsert={editMode ? (img) => insertImages([img]) : undefined}
            onDelete={removeImage}
          />
        </div>
      )}

      {isAdmin && (
        <>
          <ImageUploadDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            topicId={topic.id}
            initialFiles={uploadFiles}
            insertIntoNote={editorReady && editMode}
            onUploaded={(imgs, insert) => {
              setImages((prev) => [...prev, ...imgs]);
              if (insert) insertImages(imgs);
            }}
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
