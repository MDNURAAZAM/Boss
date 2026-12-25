"use client";

import { useRef, useState } from "react";
import ReactCrop, { type PixelCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Loader2 } from "lucide-react";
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
import { uploadImage, type UploadedImage } from "@/lib/upload-client";

/**
 * Crops an image in the browser and uploads the result as a new image of the
 * topic (the original stays in the gallery, so cropping is never destructive).
 */
export function ImageCropDialog({
  open,
  onOpenChange,
  src,
  fileName,
  topicId,
  onCropped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string;
  fileName: string;
  topicId: string;
  onCropped: (img: UploadedImage) => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [crop, setCrop] = useState<PixelCrop>();
  const [busy, setBusy] = useState(false);

  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget;
    // Start with a crop inset 10% on every side.
    setCrop({
      unit: "px",
      x: width * 0.1,
      y: height * 0.1,
      width: width * 0.8,
      height: height * 0.8,
    });
  };

  const apply = async () => {
    const img = imgRef.current;
    if (!img || !crop || crop.width < 2 || crop.height < 2) return;
    setBusy(true);
    try {
      // Displayed size → natural pixels.
      const sx = img.naturalWidth / img.width;
      const sy = img.naturalHeight / img.height;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(crop.width * sx));
      canvas.height = Math.max(1, Math.round(crop.height * sy));
      const c = canvas.getContext("2d");
      if (!c) throw new Error("Canvas is not available in this browser.");
      c.drawImage(img, crop.x * sx, crop.y * sy, crop.width * sx, crop.height * sy, 0, 0, canvas.width, canvas.height);
      // PNG keeps diagram lines and text crisp; the server re-encodes and the
      // upload helper shrinks it if it is too large.
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (!blob) throw new Error("Could not create the cropped image.");
      const base = fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "image";
      const uploaded = await uploadImage(new File([blob], `${base}-cropped.png`, { type: "image/png" }), topicId);
      onCropped(uploaded);
      toast.success("Image cropped");
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message || "Crop failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Crop image</DialogTitle>
          <DialogDescription>
            Drag the box or its edges to choose the area to keep. The original stays in the gallery.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[65vh] justify-center overflow-auto rounded-lg bg-muted/50 p-2">
          <ReactCrop crop={crop} onChange={(c) => setCrop(c)} minWidth={10} minHeight={10} keepSelection ruleOfThirds>
            {/* eslint-disable-next-line @next/next/no-img-element -- private proxy URL drawn onto a canvas */}
            <img ref={imgRef} src={src} alt="Image to crop" onLoad={onLoad} className="max-h-[60vh] w-auto" />
          </ReactCrop>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={busy || !crop}>
            {busy && <Loader2 className="animate-spin" />}
            Apply crop
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
