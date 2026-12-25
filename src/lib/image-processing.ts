import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // raw upload limit (10 MB)
export const MAX_DIMENSION = 2400; // longest edge after optimisation

export const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];

/**
 * Detects the real image type from magic bytes – the client-supplied MIME type
 * and file extension are never trusted. SVG is intentionally not supported
 * (it can carry scripts).
 */
export function sniffImageType(buf: Buffer): AllowedMime | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a") {
    return "image/gif";
  }
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
}

export type ProcessedImage = {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
};

/**
 * Re-encodes the image: strips metadata (EXIF/GPS), applies orientation,
 * downsizes large images and converts to WebP. Animated GIFs keep animation.
 * Re-encoding also neutralises polyglot files.
 */
export async function processImage(input: Buffer, mime: AllowedMime): Promise<ProcessedImage> {
  const animated = mime === "image/gif" || mime === "image/webp";
  const pipeline = sharp(input, { animated, limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 });

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  const height = info.pageHeight ?? info.height;
  return { buffer: data, mimeType: "image/webp", extension: "webp", width: info.width, height };
}

export function cleanFileName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "image";
  return base.replace(/[^\w.\- ()]+/g, "_").slice(0, 200) || "image";
}
