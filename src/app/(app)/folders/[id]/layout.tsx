import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { id as idSchema } from "@/lib/validation";

/**
 * Existence check outside the page's loading (Suspense) boundary, so unknown
 * folders get a real HTTP 404 instead of a streamed 200 with not-found UI.
 */
export default async function FolderLayout({ children, params }: LayoutProps<"/folders/[id]">) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const exists = await db.folder.findUnique({ where: { id }, select: { id: true } });
  if (!exists) notFound();
  return children;
}
