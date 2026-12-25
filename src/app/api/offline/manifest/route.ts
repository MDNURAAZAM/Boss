import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/authz";
import { getFolderPathMap } from "@/lib/queries";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Everything the service worker needs to make the whole knowledge base
 * readable offline: page URLs to cache, image URLs, and a small search index
 * (titles, folder paths, plain text) used for offline search.
 * Any signed-in user may read it – it exposes nothing beyond what they can browse.
 */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = rateLimit(`offline-manifest:${viewer.id}`, 30, 60 * 60_000);
  if (!limit.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const [folders, topics, images, paths] = await Promise.all([
    db.folder.findMany({ select: { id: true, name: true }, orderBy: [{ parentId: "asc" }, { position: "asc" }] }),
    db.topic.findMany({ select: { id: true, title: true, folderId: true, plainText: true, updatedAt: true } }),
    db.image.findMany({ select: { id: true } }),
    getFolderPathMap(),
  ]);

  return NextResponse.json(
    {
      generatedAt: new Date().toISOString(),
      pages: ["/", ...folders.map((f) => `/folders/${f.id}`)],
      images: images.map((i) => `/api/images/${i.id}`),
      index: {
        folders: folders.map((f) => ({ id: f.id, name: f.name, path: (paths.get(f.id) ?? [f.name]).slice(0, -1) })),
        topics: topics.map((t) => ({
          id: t.id,
          title: t.title,
          folderId: t.folderId,
          path: paths.get(t.folderId) ?? [],
          text: t.plainText,
          updatedAt: t.updatedAt.toISOString(),
        })),
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
