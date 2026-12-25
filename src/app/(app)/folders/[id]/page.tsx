import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import { FolderGrid } from "@/components/folders/folder-grid";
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
        select: { id: true, name: true },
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
        <section aria-labelledby="subfolders-heading" className="mb-8 rounded-3xl border bg-card/60 p-3 sm:p-4">
          <h2 id="subfolders-heading" className="mb-1 px-2 text-sm font-medium text-muted-foreground">
            Subfolders
          </h2>
          <FolderGrid folders={folder.children} label="Subfolders" />
        </section>
      )}

      <TopicList key={folder.id} folderId={folder.id} initialTopics={topics} />
    </div>
  );
}
