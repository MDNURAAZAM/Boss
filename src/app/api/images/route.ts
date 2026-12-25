import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/authz";
import { rateLimit } from "@/lib/rate-limit";
import { getStorage } from "@/lib/storage";
import { id as idSchema } from "@/lib/validation";
import {
  MAX_UPLOAD_BYTES,
  cleanFileName,
  processImage,
  sniffImageType,
} from "@/lib/image-processing";

export const runtime = "nodejs";

const json = (body: object, status: number) => NextResponse.json(body, { status });

/** Admin-only image upload: multipart/form-data with `file` and `topicId`. */
export async function POST(req: NextRequest) {
  const viewer = await getViewer();
  if (!viewer) return json({ error: "Unauthorized" }, 401);
  if (viewer.role !== "ADMIN") return json({ error: "Forbidden" }, 403);

  const limit = rateLimit(`upload:${viewer.id}`, 60, 10 * 60_000);
  if (!limit.ok) return json({ error: "Too many uploads. Try again in a few minutes." }, 429);

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return json({ error: "File is too large (max 10 MB)." }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Invalid upload." }, 400);
  }

  const file = form.get("file");
  const topicId = idSchema.safeParse(form.get("topicId"));
  if (!(file instanceof File) || !topicId.success) return json({ error: "Invalid upload." }, 400);
  if (file.size === 0) return json({ error: "The file is empty." }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return json({ error: "File is too large (max 10 MB)." }, 413);

  const topic = await db.topic.findUnique({ where: { id: topicId.data }, select: { id: true } });
  if (!topic) return json({ error: "Topic not found." }, 404);

  const raw = Buffer.from(await file.arrayBuffer());
  const mime = sniffImageType(raw);
  if (!mime) return json({ error: "Unsupported file type. Use JPEG, PNG, WebP, GIF or AVIF." }, 415);

  let processed;
  try {
    processed = await processImage(raw, mime);
  } catch {
    return json({ error: "The image could not be processed." }, 422);
  }

  const storageKey = `topics/${topic.id}/${randomUUID()}.${processed.extension}`;
  await getStorage().put(storageKey, processed.buffer, processed.mimeType);

  try {
    const image = await db.image.create({
      data: {
        topicId: topic.id,
        storageKey,
        fileName: cleanFileName(file.name),
        mimeType: processed.mimeType,
        fileSize: processed.buffer.length,
        width: processed.width,
        height: processed.height,
      },
      select: { id: true, fileName: true, width: true, height: true, fileSize: true, createdAt: true },
    });
    return json({ image: { ...image, url: `/api/images/${image.id}` } }, 201);
  } catch (err) {
    // Topic deleted mid-upload, etc. – do not leave an orphaned object.
    await getStorage().deleteMany([storageKey]).catch(() => {});
    console.error("[upload] failed to save image metadata", err);
    return json({ error: "Upload failed." }, 500);
  }
}
