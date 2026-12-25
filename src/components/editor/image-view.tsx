"use client";

import { useRef, useState } from "react";
import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { AlignCenter, AlignLeft, AlignRight, Crop, Maximize2, Trash2 } from "lucide-react";
import { useImageEdit } from "@/components/editor/image-edit-context";
import { ImageCropDialog } from "@/components/editor/image-crop-dialog";
import { ImageLightbox, type LightboxImage } from "@/components/editor/image-lightbox";
import { cn } from "@/lib/utils";

const PRESETS = [25, 50, 75, 100] as const;
const MIN_PCT = 10;
const DRAG_THRESHOLD = 5;
/** Vertical distance after which a drag also moves the image up/down in the note. */
const MOVE_THRESHOLD = 28;

export type ImageAlign = "left" | "center" | "right";
const ALIGNS: { value: ImageAlign; label: string; icon: React.ElementType }[] = [
  { value: "left", label: "Align left (text wraps on the right)", icon: AlignLeft },
  { value: "center", label: "Center", icon: AlignCenter },
  { value: "right", label: "Align right (text wraps on the left)", icon: AlignRight },
];

/**
 * Attributes for aligning an image. Side alignment needs a width below 100%
 * for text to flow next to it, so full-width/unsized images become 50%.
 */
export function imageAlignAttrs(align: ImageAlign, widthPercent: number | null) {
  return {
    align: align === "center" ? null : align,
    widthPercent: align !== "center" && (!widthPercent || widthPercent === 100) ? 50 : widthPercent,
  };
}

const clampPct = (n: number) => Math.min(100, Math.max(MIN_PCT, Math.round(n)));

/** Width of the note column (the editor element minus its padding). */
function columnWidth(el: HTMLElement) {
  const root = el.closest<HTMLElement>(".ProseMirror") ?? el.parentElement!;
  const cs = getComputedStyle(root);
  return root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
}

/** Floated images get a gutter so two 50% images fit side by side. */
export function imageWidthStyle(pct: number | null, align: ImageAlign): React.CSSProperties | undefined {
  if (!pct) return undefined;
  return { width: align === "center" ? `${pct}%` : `calc(${pct}% - 1rem)` };
}

/**
 * Image node view. In edit mode an image can be:
 *  - dragged sideways: it snaps to left / center / right; left and right
 *    float so text wraps beside it (and narrow images sit side by side).
 *    Dragging up/down moves it to another place in the note.
 *  - resized with the side handles or presets (stored as % of the column).
 *  - cropped (uploads the cropped region as a new image).
 */
export function ImageView({ node, updateAttributes, editor, selected, getPos }: ReactNodeViewProps) {
  const ctx = useImageEdit();
  const figureRef = useRef<HTMLElement>(null);
  const [dragPct, setDragPct] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ dx: number; dy: number; align: ImageAlign } | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ images: LightboxImage[]; index: number } | null>(null);

  /** Opens the viewer with every image of the note, starting at this one. */
  const openLightbox = () => {
    const images: LightboxImage[] = [];
    let index = 0;
    const here = getPos();
    editor.state.doc.descendants((n, pos) => {
      if (n.type.name !== "image") return;
      if (pos === here) index = images.length;
      images.push({ src: n.attrs.src, alt: n.attrs.alt ?? null, caption: n.attrs.caption ?? null });
    });
    setLightbox({ images, index });
  };
  const caption = (node.attrs.caption as string | null) ?? null;
  const [captionDraft, setCaptionDraft] = useState(caption ?? "");
  const [captionFocused, setCaptionFocused] = useState(false);
  // Follow external changes (undo, load latest) unless the user is typing.
  const [prevCaption, setPrevCaption] = useState(caption);
  if (caption !== prevCaption) {
    setPrevCaption(caption);
    if (!captionFocused) setCaptionDraft(caption ?? "");
  }
  const commitCaption = () => {
    const next = captionDraft.trim().slice(0, 300) || null;
    if (next !== caption) updateAttributes({ caption: next });
  };

  const { src, alt, title, width, height } = node.attrs as {
    src: string;
    alt: string | null;
    title: string | null;
    width: number | null;
    height: number | null;
  };
  const storedPct = node.attrs.widthPercent as number | null;
  const align = ((node.attrs.align as ImageAlign | null) ?? "center") satisfies ImageAlign;
  const pct = dragPct ?? storedPct;
  const editable = useEditorState({ editor, selector: ({ editor: e }) => e.isEditable });
  const busy = dragPct !== null || ghost !== null;
  const showControls = editable && (selected || busy);

  const setAlign = (a: ImageAlign) => updateAttributes(imageAlignAttrs(a, storedPct));

  // ─── Resize ────────────────────────────────────────────────────────────────
  const startResize = (side: "left" | "right") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const figure = figureRef.current;
    if (!figure) return;
    const colW = columnWidth(figure);
    const startW = figure.getBoundingClientRect().width;
    const startX = e.clientX;
    // A centred image grows on both sides, so its edge moves half as far.
    const factor = align === "center" ? 2 : 1;
    const gutter = align === "center" ? 0 : 16;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let latest = clampPct(((startW + gutter) / colW) * 100);
    setDragPct(latest);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * (side === "right" ? 1 : -1);
      latest = clampPct(((startW + gutter + dx * factor) / colW) * 100);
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

  // ─── Drag to position ──────────────────────────────────────────────────────
  const startDrag = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!editable || e.button !== 0) return;
    const figure = figureRef.current;
    const root = figure?.closest<HTMLElement>(".ProseMirror");
    const pos = getPos();
    if (!figure || !root || typeof pos !== "number") return;
    e.preventDefault(); // no text selection / native image drag
    editor.commands.setNodeSelection(pos);

    const startX = e.clientX;
    const startY = e.clientY;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let dragging = false;

    const alignAt = (clientX: number): ImageAlign => {
      const r = root.getBoundingClientRect();
      const x = (clientX - r.left) / r.width;
      return x < 1 / 3 ? "left" : x > 2 / 3 ? "right" : "center";
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      dragging = true;
      setGhost({ dx, dy, align: alignAt(ev.clientX) });
    };
    const finish = (ev: PointerEvent, commit: boolean) => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onCancel);
      setGhost(null);
      if (!dragging || !commit) return;
      drop(alignAt(ev.clientX), Math.abs(ev.clientY - startY) > MOVE_THRESHOLD ? ev.clientY : null);
    };
    const onUp = (ev: PointerEvent) => finish(ev, true);
    const onCancel = (ev: PointerEvent) => finish(ev, false);
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onCancel);
  };

  /** Applies the new alignment and, if dropped elsewhere vertically, moves the image there. */
  const drop = (nextAlign: ImageAlign, clientY: number | null) => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    const { state, view } = editor;
    const current = state.doc.nodeAt(pos);
    if (!current) return;
    const attrs = { ...current.attrs, ...imageAlignAttrs(nextAlign, storedPct) };
    const tr = state.tr.setNodeMarkup(pos, undefined, attrs);

    if (clientY !== null) {
      // Find the top-level block boundary nearest to the drop point.
      let insert = state.doc.content.size;
      let offset = 0;
      for (let i = 0; i < state.doc.childCount; i++) {
        const child = state.doc.child(i);
        if (offset !== pos) {
          const dom = view.nodeDOM(offset);
          if (dom instanceof HTMLElement) {
            const r = dom.getBoundingClientRect();
            if (clientY < r.top + r.height / 2) {
              insert = offset;
              break;
            }
          }
        }
        offset += child.nodeSize;
      }
      const end = pos + current.nodeSize;
      if (insert !== pos && insert !== end) {
        tr.delete(pos, end);
        const at = tr.mapping.map(insert);
        tr.insert(at, current.type.create(attrs));
        tr.setSelection(NodeSelection.create(tr.doc, at));
      }
    }
    view.dispatch(tr);
  };

  const shownAlign = ghost?.align ?? align;

  return (
    <NodeViewWrapper
      className={cn("note-image", ghost && "z-20")}
      data-align={align}
      style={imageWidthStyle(pct, align)}
    >
      <figure
        ref={figureRef}
        className={cn("relative m-0 w-full", ghost && "pointer-events-none opacity-80 shadow-2xl")}
        style={ghost ? { transform: `translate(${ghost.dx}px, ${ghost.dy}px)` } : undefined}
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
          onPointerDown={startDrag}
          onClick={editable ? undefined : openLightbox}
          className={cn(
            "block",
            pct ? "w-full" : "max-w-full",
            editable ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
            editable && selected && "touch-none",
            showControls && "outline-2 outline-offset-2 outline-[var(--brand)]",
          )}
        />

        {/* w-0 + min-w-full: the caption wraps to the image width instead of widening it. */}
        {editable && (selected || caption || captionFocused) && !ghost ? (
          <figcaption className="note-caption w-0 min-w-full" contentEditable={false}>
            <input
              value={captionDraft}
              maxLength={300}
              placeholder="Add a caption…"
              aria-label="Image caption"
              onChange={(e) => setCaptionDraft(e.target.value)}
              onFocus={() => setCaptionFocused(true)}
              onBlur={() => {
                setCaptionFocused(false);
                commitCaption();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setCaptionDraft(caption ?? "");
                  requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
                }
              }}
              className="w-full bg-transparent text-center outline-none placeholder:text-muted-foreground/70 focus:rounded focus:bg-muted/60"
            />
          </figcaption>
        ) : (
          caption && <figcaption className="note-caption w-0 min-w-full">{caption}</figcaption>
        )}

        {showControls && !ghost && (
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
              className="absolute top-full left-1/2 z-10 mt-2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border bg-background/95 p-0.5 text-xs whitespace-nowrap shadow-md backdrop-blur"
              onMouseDown={(e) => e.preventDefault()}
            >
              {dragPct !== null ? (
                <span className="px-2 py-1 tabular-nums">{dragPct}%</span>
              ) : (
                <>
                  {ALIGNS.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAlign(value)}
                      aria-label={label}
                      title={label}
                      aria-pressed={align === value}
                      className={cn("rounded-md p-1.5 hover:bg-muted", align === value && "bg-brand-soft text-brand")}
                    >
                      <Icon className="size-3.5" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={openLightbox}
                    aria-label="View full screen"
                    title="View full screen"
                    className="rounded-md p-1.5 hover:bg-muted"
                  >
                    <Maximize2 className="size-3.5" />
                  </button>
                  <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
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
                      <button
                        type="button"
                        onClick={() => ctx.onDelete(src)}
                        aria-label="Delete image"
                        title="Delete image"
                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {ghost && (
          <span className="absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-foreground/85 px-2 py-1 text-xs text-background capitalize shadow">
            {shownAlign}
          </span>
        )}
      </figure>

      {lightbox && (
        <ImageLightbox
          open
          images={lightbox.images}
          startIndex={lightbox.index}
          onOpenChange={(o) => !o && setLightbox(null)}
        />
      )}

      {ctx && cropOpen && (
        <ImageCropDialog
          open={cropOpen}
          onOpenChange={setCropOpen}
          src={src}
          fileName={alt ?? "image"}
          topicId={ctx.topicId}
          onCropped={(img) => {
            updateAttributes({ src: img.url, width: img.width, height: img.height });
          }}
        />
      )}
    </NodeViewWrapper>
  );
}
