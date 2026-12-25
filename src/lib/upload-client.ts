export const CLIENT_MAX_BYTES = 10 * 1024 * 1024;
export const CLIENT_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif";
const ACCEPTED = new Set(CLIENT_ACCEPT.split(","));

export type UploadedImage = {
  id: string;
  url: string;
  fileName: string;
  width: number | null;
  height: number | null;
  fileSize: number;
  createdAt: string;
};

/** Fast client-side pre-check (the server re-validates the real bytes). */
export function precheckImage(file: File): string | null {
  if (!ACCEPTED.has(file.type)) return `${file.name}: unsupported type (use JPEG, PNG, WebP, GIF or AVIF).`;
  if (file.size > CLIENT_MAX_BYTES) return `${file.name}: larger than 10 MB.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  return null;
}

/**
 * Serverless hosts cap request bodies (Vercel: 4.5 MB). Large still images are
 * downscaled/re-encoded in the browser first; the server optimises them again.
 */
export const UPLOAD_SAFE_BYTES = 4 * 1024 * 1024;
const MAX_EDGE = 2400;

async function shrinkIfNeeded(file: File): Promise<File> {
  if (file.size <= UPLOAD_SAFE_BYTES) return file;
  if (file.type === "image/gif") {
    throw new Error(`${file.name}: animated GIFs must be smaller than 4 MB.`);
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.86, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", quality));
    if (blob && blob.size <= UPLOAD_SAFE_BYTES) {
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
    }
  }
  throw new Error(`${file.name}: could not be compressed below 4 MB.`);
}

export async function uploadImage(original: File, topicId: string): Promise<UploadedImage> {
  const file = await shrinkIfNeeded(original);
  const form = new FormData();
  form.append("file", file);
  form.append("topicId", topicId);
  const res = await fetch("/api/images", { method: "POST", body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status})`);
  return body.image as UploadedImage;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
