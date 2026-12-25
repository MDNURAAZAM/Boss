"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatBytes, type UploadedImage } from "@/lib/upload-client";
import { cn } from "@/lib/utils";

/**
 * Responsive image grid with a lightbox. Admins can also insert an image into
 * the note or delete it.
 */
export function ImageGallery({
  images,
  inNote,
  isAdmin,
  canEdit,
  onAdd,
  onInsert,
  onDelete,
}: {
  images: UploadedImage[];
  /** srcs already embedded in the note body */
  inNote: Set<string>;
  isAdmin: boolean;
  canEdit: boolean;
  onAdd?: () => void;
  onInsert?: (img: UploadedImage) => void;
  onDelete?: (img: UploadedImage) => void;
}) {
  const [index, setIndex] = useState<number | null>(null);
  // Readers only see images that are not already shown inline in the note.
  const visible = isAdmin ? images : images.filter((i) => !inNote.has(i.url));
  if (!isAdmin && visible.length === 0) return null;

  const current = index !== null ? visible[index] : null;

  return (
    <section className="border-t px-4 py-3 sm:px-5" aria-label="Images">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Images {visible.length > 0 && <span className="tabular-nums">({visible.length})</span>}
        </h4>
        {isAdmin && (
          <Button variant="ghost" size="xs" onClick={onAdd} disabled={!canEdit}>
            <ImagePlus /> Add images
          </Button>
        )}
      </div>
      {visible.length === 0 ? (
        <p className="text-xs text-muted-foreground">No images yet. Paste, drop or upload images to add them.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {visible.map((img, i) => (
            <li key={img.id} className="group relative aspect-[4/3] overflow-hidden rounded-lg border bg-muted">
              <button type="button" className="size-full" onClick={() => setIndex(i)} aria-label={`View ${img.fileName}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- auth-protected, pre-optimised images */}
                <img
                  src={img.url}
                  alt={img.fileName}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </button>
              {isAdmin && inNote.has(img.url) && (
                <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">In note</span>
              )}
              {isAdmin && canEdit && (
                <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                  {onInsert && (
                  <button
                    type="button"
                    onClick={() => onInsert(img)}
                    aria-label="Insert into note"
                    title="Insert into note"
                    className="rounded-md bg-black/60 p-1 text-white hover:bg-black/80"
                  >
                    <Plus className="size-3.5" />
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDelete?.(img)}
                    aria-label="Delete image"
                    title="Delete image"
                    className="rounded-md bg-black/60 p-1 text-white hover:bg-red-600"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={current !== null} onOpenChange={(o) => !o && setIndex(null)}>
        <DialogContent className="max-w-[min(96vw,1100px)] gap-2 border-0 bg-transparent p-0 shadow-none sm:max-w-[min(96vw,1100px)]">
          <DialogTitle className="sr-only">{current?.fileName}</DialogTitle>
          {current && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current.url} alt={current.fileName} className="mx-auto max-h-[82vh] w-auto rounded-lg object-contain" />
              <p className="mt-2 text-center text-xs text-white/80">
                {current.fileName}
                {current.width && current.height ? ` · ${current.width}×${current.height}` : ""} · {formatBytes(current.fileSize)}
              </p>
              {visible.length > 1 && (
                <>
                  <NavBtn side="left" onClick={() => setIndex((i) => ((i ?? 0) - 1 + visible.length) % visible.length)} />
                  <NavBtn side="right" onClick={() => setIndex((i) => ((i ?? 0) + 1) % visible.length)} />
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function NavBtn({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Previous image" : "Next image"}
      className={cn(
        "absolute top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <Icon className="size-5" />
    </button>
  );
}
