"use client";

import { useRef, useState } from "react";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { Crop } from "lucide-react";
import { useImageEdit } from "@/components/editor/image-edit-context";
import { ImageCropDialog } from "@/components/editor/image-crop-dialog";
import { cn } from "@/lib/utils";

const PRESETS = [25, 50, 75, 100] as const;
const MIN_PCT = 10;

const clampPct = (n: number) => Math.min(100, Math.max(MIN_PCT, Math.round(n)));

/**
 * Image node view. In edit mode a selected image gets side handles to resize
 * it (stored as a % of the note width, so it scales on any screen), size
 * presets, and a Crop action that uploads the cropped region as a new image.
 */
export function ImageView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
  const ctx = useImageEdit();
  const figureRef = useRef<HTMLElement>(null);
  const [dragPct, setDragPct] = useState<number | null>(null);
  const [cropOpen, setCropOpen] = useState(false);

  const { src, alt, title, width, height } = node.attrs as {
    src: string;
    alt: string | null;
    title: string | null;
    width: number | null;
    height: number | null;
  };
  const storedPct = node.attrs.widthPercent as number | null;
  const pct = dragPct ?? storedPct;
  const editable = editor.isEditable;
  const showControls = editable && (selected || dragPct !== null);

  const startResize = (side: "left" | "right") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const figure = figureRef.current;
    const container = figure?.parentElement;
    if (!figure || !container) return;
    const containerW = container.getBoundingClientRect().width;
    const startW = figure.getBoundingClientRect().width;
    const startX = e.clientX;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let latest = clampPct((startW / containerW) * 100);
    setDragPct(latest);

    // The figure is centred, so an edge moves half as far as the width changes.
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * (side === "right" ? 1 : -1);
      latest = clampPct(((startW + dx * 2) / containerW) * 100);
      setDragPct(latest);
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      setDragPct(null);
      updateAttributes({ widthPercent: latest });
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  return (
    <NodeViewWrapper className="note-image my-4 flex justify-center" data-drag-handle="">
      <figure
        ref={figureRef}
        className="relative m-0 max-w-full"
        style={pct ? { width: `${pct}%` } : undefined}
        data-width-percent={storedPct ?? undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- private proxy URL, sized by the note */}
        <img
          src={src}
          alt={alt ?? ""}
          title={title ?? undefined}
          width={width ?? undefined}
          height={height ?? undefined}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={cn("block", pct && "w-full", showControls && "outline-2 outline-offset-2 outline-[var(--brand)]")}
        />

        {showControls && (
          <>
            {(["left", "right"] as const).map((side) => (
              <span
                key={side}
                role="slider"
                aria-label={`Resize image from the ${side}`}
                aria-valuemin={MIN_PCT}
                aria-valuemax={100}
                aria-valuenow={pct ?? 100}
                tabIndex={-1}
                contentEditable={false}
                onPointerDown={startResize(side)}
                className={cn(
                  "absolute top-1/2 z-10 h-12 w-3 -translate-y-1/2 cursor-ew-resize touch-none rounded-full border-2 border-white bg-[var(--brand)] shadow",
                  side === "left" ? "-left-1.5" : "-right-1.5",
                )}
              />
            ))}

            <div
              contentEditable={false}
              className="absolute top-full left-1/2 z-10 mt-2 flex -translate-x-1/2 whitespace-nowrap items-center gap-0.5 rounded-lg border bg-background/95 p-0.5 text-xs shadow-md backdrop-blur"
              onMouseDown={(e) => e.preventDefault()}
            >
              {dragPct !== null ? (
                <span className="px-2 py-1 tabular-nums">{dragPct}%</span>
              ) : (
                <>
                  {PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => updateAttributes({ widthPercent: p })}
                      aria-pressed={storedPct === p}
                      className={cn(
                        "rounded-md px-2 py-1 tabular-nums hover:bg-muted",
                        storedPct === p && "bg-brand-soft text-brand",
                      )}
                    >
                      {p}%
                    </button>
                  ))}
                  {ctx && (
                    <>
                      <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
                      <button
                        type="button"
                        onClick={() => setCropOpen(true)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted"
                      >
                        <Crop className="size-3.5" /> Crop
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </figure>

      {ctx && cropOpen && (
        <ImageCropDialog
          open={cropOpen}
          onOpenChange={setCropOpen}
          src={src}
          fileName={alt ?? "image"}
          topicId={ctx.topicId}
          onCropped={(img) => {
            ctx.onImageCreated(img);
            updateAttributes({
              src: img.url,
              width: img.width,
              height: img.height,
            });
          }}
        />
      )}
    </NodeViewWrapper>
  );
}
