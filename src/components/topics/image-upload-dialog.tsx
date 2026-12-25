"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CLIENT_ACCEPT,
  formatBytes,
  precheckImage,
  uploadImage,
  type UploadedImage,
} from "@/lib/upload-client";
import { cn } from "@/lib/utils";

type Item = { key: string; file: File; preview: string; state: "ready" | "uploading" | "done" | "error"; error?: string };

/**
 * Preview-before-upload dialog. Images are only uploaded after the admin
 * confirms. `insertIntoNote` controls the default of the "insert" checkbox.
 */
export function ImageUploadDialog({
  open,
  onOpenChange,
  topicId,
  initialFiles,
  insertIntoNote,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  initialFiles?: File[];
  insertIntoNote: boolean;
  onUploaded: (images: UploadedImage[], insert: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [insert, setInsert] = useState(insertIntoNote);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (files: File[]) => {
    const next: Item[] = [];
    for (const file of files) {
      const problem = precheckImage(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      next.push({ key: crypto.randomUUID(), file, preview: URL.createObjectURL(file), state: "ready" });
    }
    setItems((prev) => [...prev, ...next].slice(0, 20));
  };

  useEffect(() => {
    if (open) {
      setInsert(insertIntoNote);
      if (initialFiles?.length) addFiles(initialFiles);
    } else {
      setItems((prev) => {
        prev.forEach((i) => URL.revokeObjectURL(i.preview));
        return [];
      });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = useMemo(() => items.filter((i) => i.state === "ready" || i.state === "error"), [items]);

  const upload = async () => {
    setBusy(true);
    const uploaded: UploadedImage[] = [];
    for (const item of ready) {
      setItems((prev) => prev.map((i) => (i.key === item.key ? { ...i, state: "uploading", error: undefined } : i)));
      try {
        const img = await uploadImage(item.file, topicId);
        uploaded.push(img);
        setItems((prev) => prev.map((i) => (i.key === item.key ? { ...i, state: "done" } : i)));
      } catch (err) {
        setItems((prev) =>
          prev.map((i) => (i.key === item.key ? { ...i, state: "error", error: (err as Error).message } : i)),
        );
      }
    }
    setBusy(false);
    if (uploaded.length) {
      onUploaded(uploaded, insert);
      toast.success(`${uploaded.length} image${uploaded.length === 1 ? "" : "s"} uploaded`);
    }
    if (uploaded.length === ready.length) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add images</DialogTitle>
          <DialogDescription>JPEG, PNG, WebP, GIF or AVIF · up to 10 MB each. Images are optimised automatically.</DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(Array.from(e.dataTransfer.files));
          }}
          onClick={() => inputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors hover:border-brand hover:bg-brand-soft"
        >
          <ImagePlus className="size-6 text-muted-foreground" />
          <p className="text-sm">
            <span className="font-medium text-brand">Choose files</span> or drag them here
          </p>
          <input
            ref={inputRef}
            type="file"
            accept={CLIENT_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>

        {items.length > 0 && (
          <ul className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {items.map((item) => (
              <li key={item.key} className="group relative aspect-square overflow-hidden rounded-lg border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                <img src={item.preview} alt={item.file.name} className="size-full object-cover" />
                <div
                  className={cn(
                    "absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity",
                    item.state !== "ready" && "opacity-100",
                  )}
                >
                  {item.state === "uploading" && <Loader2 className="size-5 animate-spin text-white" />}
                  {item.state === "done" && <CheckCircle2 className="size-5 text-emerald-400" />}
                  {item.state === "error" && (
                    <span title={item.error}>
                      <AlertCircle className="size-5 text-red-300" />
                    </span>
                  )}
                </div>
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                  {formatBytes(item.file.size)}
                </span>
                {item.state !== "uploading" && item.state !== "done" && (
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => {
                      URL.revokeObjectURL(item.preview);
                      setItems((prev) => prev.filter((i) => i.key !== item.key));
                    }}
                    className="absolute top-1 right-1 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {items.some((i) => i.state === "error") && (
          <p className="text-xs text-destructive">
            {items.filter((i) => i.state === "error").map((i) => i.error).join(" · ")}
          </p>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={insert} onChange={(e) => setInsert(e.target.checked)} className="size-4 accent-[var(--brand)]" />
          Insert into the note at the cursor
        </label>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={upload} disabled={busy || ready.length === 0}>
            {busy && <Loader2 className="animate-spin" />}
            Upload {ready.length > 0 ? ready.length : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
