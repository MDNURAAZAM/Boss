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

export async function uploadImage(file: File, topicId: string): Promise<UploadedImage> {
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
