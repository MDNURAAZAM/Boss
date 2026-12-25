"use server";

import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/authz";
import { runAction } from "@/lib/action";
import { removeImageFromDoc, type JSONContent } from "@/lib/content";
import { deleteObjectsQuietly } from "@/lib/storage";
import { deleteSchema } from "@/lib/validation";

/**
 * Deletes an image and removes any reference to it from the topic content.
 * Returns the new content/version when the document changed, so an open
 * editor can adopt it without a version conflict.
 */
export async function deleteImage(input: { id: string }) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { id } = deleteSchema.parse(input);

    const result = await db.$transaction(async (tx) => {
      const image = await tx.image.findUniqueOrThrow({
        where: { id },
        select: { id: true, storageKey: true, topicId: true },
      });
      await tx.image.delete({ where: { id } });

      const topic = await tx.topic.findUniqueOrThrow({
        where: { id: image.topicId },
        select: { content: true },
      });
      const { doc, changed } = removeImageFromDoc(topic.content as JSONContent, `/api/images/${id}`);
      let updated: { version: number; content: JSONContent } | null = null;
      if (changed) {
        const t = await tx.topic.update({
          where: { id: image.topicId },
          data: { content: doc as object, version: { increment: 1 }, updatedById: admin.id },
          select: { version: true },
        });
        updated = { version: t.version, content: doc };
      }
      return { storageKey: image.storageKey, topicId: image.topicId, updated };
    });

    await deleteObjectsQuietly([result.storageKey]);
    return { id, topicId: result.topicId, updated: result.updated };
  });
}
