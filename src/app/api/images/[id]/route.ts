import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/authz";
import { getStorage } from "@/lib/storage";
import { id as idSchema } from "@/lib/validation";

export const runtime = "nodejs";

/** Streams a private image from object storage to signed-in users. */
export async function GET(_req: Request, ctx: RouteContext<"/api/images/[id]">) {
  const viewer = await getViewer();
  if (!viewer) return new NextResponse("Unauthorized", { status: 401 });

  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return new NextResponse("Not found", { status: 404 });

  const image = await db.image.findUnique({
    where: { id: parsed.data },
    select: { storageKey: true, mimeType: true },
  });
  if (!image) return new NextResponse("Not found", { status: 404 });

  const object = await getStorage().get(image.storageKey);
  if (!object) return new NextResponse("Not found", { status: 404 });

  const body = Buffer.isBuffer(object.body) ? new Uint8Array(object.body) : (object.body as ReadableStream);
  return new NextResponse(body, {
    headers: {
      "Content-Type": image.mimeType,
      // Image ids are immutable, so they can be cached forever – privately.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
