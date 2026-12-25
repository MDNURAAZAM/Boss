import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";

export type FolderNode = {
  id: string;
  name: string;
  parentId: string | null;
  position: number;
  topicCount: number;
};

/** Flat list of every folder (ordered). The client builds the tree from it. */
export const getAllFolders = cache(async (): Promise<FolderNode[]> => {
  const rows = await db.folder.findMany({
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, parentId: true, position: true, _count: { select: { topics: true } } },
  });
  return rows.map(({ _count, ...f }) => ({ ...f, topicCount: _count.topics }));
});

/** Ancestors of a folder, root first, including the folder itself. */
export async function getFolderPath(folderId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.$queryRaw<{ id: string; name: string; depth: number }[]>`
    WITH RECURSIVE ancestors AS (
      SELECT id, name, "parentId", 0 AS depth FROM "Folder" WHERE id = ${folderId}
      UNION ALL
      SELECT f.id, f.name, f."parentId", a.depth + 1
      FROM "Folder" f JOIN ancestors a ON f.id = a."parentId"
      WHERE a.depth < 1000
    )
    SELECT id, name, depth FROM ancestors ORDER BY depth DESC`;
  return rows.map(({ id, name }) => ({ id, name }));
}

/** All descendant folder ids (excluding the folder itself). */
export async function getDescendantIds(
  folderId: string,
  client: Pick<typeof db, "$queryRaw"> = db,
): Promise<string[]> {
  const rows = await client.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE tree AS (
      SELECT id FROM "Folder" WHERE "parentId" = ${folderId}
      UNION ALL
      SELECT f.id FROM "Folder" f JOIN tree t ON f."parentId" = t.id
    )
    SELECT id FROM tree`;
  return rows.map((r) => r.id);
}

/** Map folderId -> path of names (root first). Built from one cached query. */
export async function getFolderPathMap(): Promise<Map<string, string[]>> {
  const folders = await getAllFolders();
  const byId = new Map(folders.map((f) => [f.id, f]));
  const memo = new Map<string, string[]>();
  const resolve = (id: string, guard = 0): string[] => {
    const hit = memo.get(id);
    if (hit) return hit;
    const f = byId.get(id);
    if (!f || guard > 1000) return [];
    const path = [...(f.parentId ? resolve(f.parentId, guard + 1) : []), f.name];
    memo.set(id, path);
    return path;
  };
  folders.forEach((f) => resolve(f.id));
  return memo;
}

export async function getStats() {
  const [folders, topics, images] = await Promise.all([
    db.folder.count(),
    db.topic.count(),
    db.image.count(),
  ]);
  return { folders, topics, images };
}

export async function getRecentlyUpdatedTopics(limit = 8) {
  const [topics, paths] = await Promise.all([
    db.topic.findMany({
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: { id: true, title: true, folderId: true, updatedAt: true },
    }),
    getFolderPathMap(),
  ]);
  return topics.map((t) => ({ ...t, path: paths.get(t.folderId) ?? [] }));
}

export async function getRecentlyOpenedTopics(userId: string, limit = 8) {
  const [views, paths] = await Promise.all([
    db.topicView.findMany({
      where: { userId },
      orderBy: { viewedAt: "desc" },
      take: limit,
      select: { viewedAt: true, topic: { select: { id: true, title: true, folderId: true } } },
    }),
    getFolderPathMap(),
  ]);
  return views.map((v) => ({ ...v.topic, viewedAt: v.viewedAt, path: paths.get(v.topic.folderId) ?? [] }));
}

// ─── Search ─────────────────────────────────────────────────────────────────

export type SearchResult =
  | { kind: "folder"; id: string; title: string; path: string[]; folderId: string }
  | {
      kind: "topic";
      id: string;
      title: string;
      path: string[];
      folderId: string;
      snippet: string;
      updatedAt: string;
    };

/** Splits a query into safe search terms (letters, digits, underscore only). */
export function searchTerms(q: string): string[] {
  return Array.from(new Set(q.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean))).slice(0, 8);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function searchKnowledgeBase(query: string, limit = 30): Promise<SearchResult[]> {
  const q = query.trim();
  const terms = searchTerms(q);
  // Prefix matching for each term: "clos fun" => clos:* & fun:*
  const tsquery = terms.map((t) => `${t}:*`).join(" & ");
  const like = `%${escapeLike(q)}%`;
  const firstTerm = terms[0] ?? q.toLowerCase();

  const [topics, folders, paths] = await Promise.all([
    db.$queryRaw<
      { id: string; title: string; folderId: string; updatedAt: Date; snippet: string }[]
    >`
      SELECT t.id, t.title, t."folderId", t."updatedAt",
        CASE
          WHEN strpos(lower(t."plainText"), ${firstTerm}) > 0 THEN
            substr(t."plainText", greatest(strpos(lower(t."plainText"), ${firstTerm}) - 70, 1), 220)
          ELSE left(t."plainText", 220)
        END AS snippet
      FROM "Topic" t
      WHERE (${tsquery} <> '' AND t."searchVector" @@ to_tsquery('simple', ${tsquery}))
         OR t.title ILIKE ${like}
         OR t."plainText" ILIKE ${like}
      ORDER BY
        (CASE WHEN lower(t.title) = lower(${q}) THEN 3 ELSE 0 END)
        + (CASE WHEN t.title ILIKE ${like} THEN 1.5 ELSE 0 END)
        + (CASE WHEN ${tsquery} <> '' THEN ts_rank(t."searchVector", to_tsquery('simple', ${tsquery})) ELSE 0 END)
        DESC,
        t."updatedAt" DESC
      LIMIT ${limit}`,
    db.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM "Folder"
      WHERE name ILIKE ${like} OR (${firstTerm} <> '' AND name ILIKE ${`%${escapeLike(firstTerm)}%`})
      ORDER BY (CASE WHEN lower(name) = lower(${q}) THEN 0 ELSE 1 END), similarity(name, ${q}) DESC
      LIMIT 10`,
    getFolderPathMap(),
  ]);

  return [
    ...folders.map((f) => {
      const path = paths.get(f.id) ?? [f.name];
      return { kind: "folder" as const, id: f.id, title: f.name, path: path.slice(0, -1), folderId: f.id };
    }),
    ...topics.map((t) => ({
      kind: "topic" as const,
      id: t.id,
      title: t.title,
      folderId: t.folderId,
      path: paths.get(t.folderId) ?? [],
      snippet: t.snippet.replace(/\s+/g, " ").trim(),
      updatedAt: t.updatedAt.toISOString(),
    })),
  ];
}
