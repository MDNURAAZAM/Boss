import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Folder, Home } from "lucide-react";
import { db } from "@/lib/db";
import { getFolderPath } from "@/lib/queries";
import { countWords, type JSONContent } from "@/lib/content";
import { id as idSchema } from "@/lib/validation";
import { FolderHeaderActions } from "@/components/folders/folder-header-actions";
import { TopicList } from "@/components/topics/topic-list";
import type { TopicData } from "@/components/topics/topic-item";

async function loadFolder(id: string) {
  if (!idSchema.safeParse(id).success) return null;
  return db.folder.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      parentId: true,
      children: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, _count: { select: { topics: true, children: true } } },
      },
      topics: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          title: true,
          content: true,
          version: true,
          updatedAt: true,
          plainText: true,
          images: {
            orderBy: { createdAt: "asc" },
            select: { id: true, fileName: true, width: true, height: true, fileSize: true, createdAt: true },
          },
        },
      },
    },
  });
}

export async function generateMetadata({ params }: PageProps<"/folders/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return { title: "Not found" };
  const folder = await db.folder.findUnique({ where: { id }, select: { name: true } });
  return { title: folder?.name ?? "Not found" };
}

export default async function FolderPage({ params }: PageProps<"/folders/[id]">) {
  const { id } = await params;
  const [folder, path] = await Promise.all([loadFolder(id), getFolderPath(id).catch(() => [])]);
  if (!folder) notFound();

  const topics: TopicData[] = folder.topics.map((t) => ({
    id: t.id,
    title: t.title,
    content: t.content as JSONContent,
    version: t.version,
    updatedAt: t.updatedAt.toISOString(),
    wordCount: countWords(t.plainText),
    images: t.images.map((img) => ({ ...img, url: `/api/images/${img.id}`, createdAt: img.createdAt.toISOString() })),
  }));

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
      <nav aria-label="Breadcrumb" className="mb-3 overflow-x-auto">
        <ol className="flex items-center gap-1 text-sm whitespace-nowrap text-muted-foreground">
          <li>
            <Link href="/" className="flex items-center rounded p-0.5 hover:text-foreground" aria-label="Home">
              <Home className="size-3.5" />
            </Link>
          </li>
          {path.map((p, i) => (
            <li key={p.id} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 shrink-0" />
              {i === path.length - 1 ? (
                <span aria-current="page" className="font-medium text-foreground">
                  {p.name}
                </span>
              ) : (
                <Link href={`/folders/${p.id}`} className="hover:text-foreground hover:underline">
                  {p.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <header className="mb-6 flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{folder.name}</h1>
        <FolderHeaderActions folder={{ id: folder.id, name: folder.name, parentId: folder.parentId }} />
      </header>

      {folder.children.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">Subfolders</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {folder.children.map((child) => (
              <li key={child.id}>
                <Link
                  href={`/folders/${child.id}`}
                  className="group flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors hover:border-brand/40 hover:bg-brand-soft"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted group-hover:bg-background">
                    <Folder className="size-4 text-brand" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{child.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {child._count.topics} {child._count.topics === 1 ? "topic" : "topics"}
                      {child._count.children > 0 &&
                        ` · ${child._count.children} folder${child._count.children === 1 ? "" : "s"}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <TopicList key={folder.id} folderId={folder.id} initialTopics={topics} />
    </div>
  );
}
