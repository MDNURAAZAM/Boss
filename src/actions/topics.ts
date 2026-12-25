"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/authz";
import { runAction } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { ContentError, docToPlainText, sanitizeDoc } from "@/lib/content";
import { deleteObjectsQuietly } from "@/lib/storage";
import {
  createTopicSchema,
  deleteSchema,
  id as idSchema,
  moveTopicSchema,
  reorderTopicsSchema,
  updateTopicSchema,
} from "@/lib/validation";

export async function createTopic(input: { folderId: string; title: string }) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { folderId, title } = createTopicSchema.parse(input);
    const folder = await db.folder.findUnique({ where: { id: folderId }, select: { id: true } });
    if (!folder) throw new AppError("Folder not found.", "NOT_FOUND");
    const last = await db.topic.aggregate({ where: { folderId }, _max: { position: true } });
    const topic = await db.topic.create({
      data: {
        folderId,
        title,
        position: (last._max.position ?? -1) + 1,
        createdById: admin.id,
        updatedById: admin.id,
      },
      select: { id: true, title: true, content: true, version: true, position: true, updatedAt: true },
    });
    revalidatePath("/", "layout");
    return { ...topic, updatedAt: topic.updatedAt.toISOString() };
  });
}

/**
 * Auto-save endpoint. Uses optimistic concurrency: the write only succeeds if
 * the row is still at `expectedVersion`; otherwise a CONFLICT is returned and
 * nothing is overwritten. Content is sanitised before it is stored.
 */
export async function updateTopic(input: {
  id: string;
  expectedVersion: number;
  title?: string;
  content?: unknown;
}) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { id, expectedVersion, title, content } = updateTopicSchema.parse(input);

    const data: { title?: string; content?: object; plainText?: string } = {};
    if (title !== undefined) data.title = title;
    if (content !== undefined) {
      try {
        const clean = sanitizeDoc(content);
        data.content = clean;
        data.plainText = docToPlainText(clean);
      } catch (err) {
        if (err instanceof ContentError) throw new AppError(err.message);
        throw err;
      }
    }

    const result = await db.topic.updateMany({
      where: { id, version: expectedVersion },
      data: { ...data, version: { increment: 1 }, updatedById: admin.id },
    });

    if (result.count === 0) {
      const current = await db.topic.findUnique({ where: { id }, select: { version: true } });
      if (!current) throw new AppError("This topic no longer exists.", "NOT_FOUND");
      throw new AppError(
        "This topic was changed elsewhere. Reload to get the latest version.",
        "CONFLICT",
      );
    }

    const saved = await db.topic.findUniqueOrThrow({
      where: { id },
      select: { version: true, updatedAt: true },
    });
    return { version: saved.version, updatedAt: saved.updatedAt.toISOString() };
  });
}

export async function deleteTopic(input: { id: string }) {
  return runAction(async () => {
    await requireAdmin();
    const { id } = deleteSchema.parse(input);
    const images = await db.image.findMany({ where: { topicId: id }, select: { storageKey: true } });
    await db.topic.delete({ where: { id } });
    await deleteObjectsQuietly(images.map((i) => i.storageKey));
    revalidatePath("/", "layout");
    return { id };
  });
}

export async function reorderTopics(input: { folderId: string; orderedIds: string[] }) {
  return runAction(async () => {
    await requireAdmin();
    const { folderId, orderedIds } = reorderTopicsSchema.parse(input);
    await db.$transaction(async (tx) => {
      const existing = await tx.topic.findMany({ where: { folderId }, select: { id: true } });
      const set = new Set(existing.map((t) => t.id));
      const unique = new Set(orderedIds);
      if (unique.size !== orderedIds.length || unique.size !== set.size || orderedIds.some((i) => !set.has(i))) {
        throw new AppError("The topic list changed. Reload and try again.", "CONFLICT");
      }
      // Position-only change: does not bump `version` or `updatedAt` semantics for content.
      await Promise.all(
        orderedIds.map((topicId, position) => tx.topic.update({ where: { id: topicId }, data: { position } })),
      );
    });
    revalidatePath(`/folders/${folderId}`);
    return { folderId };
  });
}

export async function moveTopic(input: { id: string; folderId: string }) {
  return runAction(async () => {
    await requireAdmin();
    const { id, folderId } = moveTopicSchema.parse(input);
    const folder = await db.folder.findUnique({ where: { id: folderId }, select: { id: true } });
    if (!folder) throw new AppError("Target folder not found.", "NOT_FOUND");
    const last = await db.topic.aggregate({ where: { folderId }, _max: { position: true } });
    await db.topic.update({
      where: { id },
      data: { folderId, position: (last._max.position ?? -1) + 1 },
    });
    revalidatePath("/", "layout");
    return { id, folderId };
  });
}

/** Latest server copy of a topic – used to resolve auto-save conflicts. */
export async function getTopicForEdit(topicId: string) {
  return runAction(async () => {
    await requireAdmin();
    const id = idSchema.parse(topicId);
    const topic = await db.topic.findUnique({
      where: { id },
      select: { id: true, title: true, content: true, version: true },
    });
    if (!topic) throw new AppError("This topic no longer exists.", "NOT_FOUND");
    return topic as { id: string; title: string; content: import("@/lib/content").JSONContent; version: number };
  });
}

/** Records that the current user opened a topic (any signed-in user; own data only). */
export async function recordTopicView(topicId: string) {
  return runAction(async () => {
    const viewer = await requireUser();
    const id = idSchema.parse(topicId);
    await db.topicView.upsert({
      where: { userId_topicId: { userId: viewer.id, topicId: id } },
      create: { userId: viewer.id, topicId: id },
      update: { viewedAt: new Date() },
    });
  });
}
