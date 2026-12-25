"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";

export type LightboxImage = { src: string; alt: string | null; caption: string | null };

const SWIPE_PX = 50;

/**
 * Full-screen image viewer: fit-to-screen or actual size (click / Z), previous
 * and next with the arrow keys, buttons or a swipe, Esc to close.
 */
export function ImageLightbox({
  images,
  startIndex,
  open,
  onOpenChange,
}: {
  images: LightboxImage[];
  startIndex: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [zoomed, setZoomed] = useState(false);
  const [prevStart, setPrevStart] = useState(startIndex);
  if (startIndex !== prevStart) {
    setPrevStart(startIndex);
    setIndex(startIndex);
  }
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  const count = images.length;
  const image = images[Math.min(index, count - 1)];
  const go = (delta: number) => {
    if (count < 2) return;
    setZoomed(false);
    setIndex((i) => (i + delta + count) % count);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key.toLowerCase() === "z") setZoomed((z) => !z);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!image) return null;

  const iconBtn =
    "flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white";

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) setZoomed(false);
        onOpenChange(o);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col outline-none data-open:animate-in data-open:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">{image.caption || image.alt || "Image"}</DialogPrimitive.Title>

          {/* Top bar */}
          <div className="flex items-center justify-between gap-2 p-3 text-sm text-white/80">
            <span className="tabular-nums">{count > 1 ? `${index + 1} / ${count}` : ""}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={iconBtn}
                onClick={() => {
                  if (swiped.current) return void (swiped.current = false);
                  setZoomed((z) => !z);
                }}
                aria-label={zoomed ? "Fit to screen" : "Actual size"}
                title={zoomed ? "Fit to screen (Z)" : "Actual size (Z)"}
              >
                {zoomed ? <ZoomOut className="size-5" /> : <ZoomIn className="size-5" />}
              </button>
              <a
                href={image.src}
                target="_blank"
                rel="noopener noreferrer"
                className={iconBtn}
                aria-label="Open original in a new tab"
                title="Open original in a new tab"
              >
                <ExternalLink className="size-5" />
              </a>
              <DialogPrimitive.Close className={iconBtn} aria-label="Close" title="Close (Esc)">
                <X className="size-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Image */}
          <div className="relative min-h-0 flex-1">
            <div
              className={cn(
                "absolute inset-0",
                zoomed ? "overflow-auto" : "flex items-center justify-center overflow-hidden px-2 sm:px-16",
              )}
              onPointerDown={(e) => {
                if (!zoomed) swipe.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerUp={(e) => {
                const s = swipe.current;
                swipe.current = null;
                if (!s) return;
                const dx = e.clientX - s.x;
                if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - s.y)) {
                  swiped.current = true;
                  go(dx < 0 ? 1 : -1);
                }
              }}
              onClick={(e) => {
                // Clicking the dark area around a fitted image closes the viewer.
                if (e.target === e.currentTarget && !zoomed) onOpenChange(false);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- private proxy URL */}
              <img
                key={image.src}
                src={image.src}
                alt={image.alt ?? ""}
                draggable={false}
                onClick={() => setZoomed((z) => !z)}
                className={cn(
                  "select-none",
                  zoomed
                    ? "m-auto block max-w-none cursor-zoom-out"
                    : "max-h-full max-w-full cursor-zoom-in rounded-md object-contain shadow-2xl",
                )}
              />
            </div>
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous image"
                  className={cn(iconBtn, "absolute top-1/2 left-2 -translate-y-1/2 sm:left-4")}
                >
                  <ChevronLeft className="size-6" />
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next image"
                  className={cn(iconBtn, "absolute top-1/2 right-2 -translate-y-1/2 sm:right-4")}
                >
                  <ChevronRight className="size-6" />
                </button>
              </>
            )}
          </div>

          {/* Caption */}
          <div className="min-h-12 px-4 py-3 text-center text-sm text-white/85">{image.caption}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
