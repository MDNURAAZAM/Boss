"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/authz";
import { runAction } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { getDescendantIds } from "@/lib/queries";
import { deleteObjectsQuietly } from "@/lib/storage";
import {
  createFolderSchema,
  deleteSchema,
  moveFolderSchema,
  renameFolderSchema,
} from "@/lib/validation";

const refresh = () => revalidatePath("/", "layout");

export async function createFolder(input: { name: string; parentId: string | null }) {
  return runAction(async () => {
    await requireAdmin();
    const { name, parentId } = createFolderSchema.parse(input);
    if (parentId) {
      const parent = await db.folder.findUnique({ where: { id: parentId }, select: { id: true } });
      if (!parent) throw new AppError("Parent folder not found.", "NOT_FOUND");
    }
    const last = await db.folder.aggregate({ where: { parentId }, _max: { position: true } });
    const folder = await db.folder.create({
      data: { name, parentId, position: (last._max.position ?? -1) + 1 },
      select: { id: true, name: true, parentId: true },
    });
    refresh();
    return folder;
  });
}

export async function renameFolder(input: { id: string; name: string }) {
  return runAction(async () => {
    await requireAdmin();
    const { id, name } = renameFolderSchema.parse(input);
    await db.folder.update({ where: { id }, data: { name } });
    refresh();
    return { id, name };
  });
}

/** Moves a folder under a new parent (or to root) and/or reorders it among siblings. */
export async function moveFolder(input: { id: string; parentId: string | null; index?: number }) {
  return runAction(async () => {
    await requireAdmin();
    const { id, parentId, index } = moveFolderSchema.parse(input);
    if (parentId === id) throw new AppError("A folder cannot be moved into itself.");

    for (let attempt = 0; ; attempt++) {
      try {
        await db.$transaction(
          async (tx) => {
            const folder = await tx.folder.findUnique({ where: { id }, select: { id: true } });
            if (!folder) throw new AppError("Folder not found.", "NOT_FOUND");

            if (parentId) {
              const parent = await tx.folder.findUnique({ where: { id: parentId }, select: { id: true } });
              if (!parent) throw new AppError("Target folder not found.", "NOT_FOUND");
              const descendants = await getDescendantIds(id, tx);
              if (descendants.includes(parentId)) {
                throw new AppError("A folder cannot be moved into one of its own subfolders.");
              }
            }

            const siblings = await tx.folder.findMany({
              where: { parentId, NOT: { id } },
              orderBy: [{ position: "asc" }, { createdAt: "asc" }],
              select: { id: true, position: true },
            });
            const at = Math.min(index ?? siblings.length, siblings.length);
            const ordered = [...siblings.slice(0, at), { id, position: -1 }, ...siblings.slice(at)];

            await tx.folder.update({ where: { id }, data: { parentId, position: at } });
            await Promise.all(
              ordered.map((f, i) =>
                f.id !== id && f.position !== i
                  ? tx.folder.update({ where: { id: f.id }, data: { position: i } })
                  : null,
              ),
            );
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (err) {
        // Retry on serialization conflicts (concurrent moves).
        const retryable = err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
        if (!retryable || attempt >= 2) throw err;
      }
    }
    refresh();
    return { id, parentId };
  });
}

export async function deleteFolder(input: { id: string }) {
  return runAction(async () => {
    await requireAdmin();
    const { id } = deleteSchema.parse(input);
    const folderIds = [id, ...(await getDescendantIds(id))];
    const images = await db.image.findMany({
      where: { topic: { folderId: { in: folderIds } } },
      select: { storageKey: true },
    });
    // Subfolders, topics, images and views are removed by ON DELETE CASCADE.
    await db.folder.delete({ where: { id } });
    await deleteObjectsQuietly(images.map((i) => i.storageKey));
    refresh();
    return { id, deletedFolders: folderIds.length };
  });
}
