import { z } from "zod";

export const id = z.string().regex(/^[a-z0-9]{20,40}$/, "Invalid id.");

const name = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be at most ${max} characters.`)
    // No control characters
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), `${label} contains invalid characters.`);

export const folderName = name("Folder name", 120);
export const topicTitle = name("Title", 200);

export const createFolderSchema = z.object({ name: folderName, parentId: id.nullable() });
export const renameFolderSchema = z.object({ id, name: folderName });
export const moveFolderSchema = z.object({
  id,
  parentId: id.nullable(),
  /** Target index among the new siblings; omitted => append */
  index: z.number().int().min(0).max(100_000).optional(),
});
export const deleteSchema = z.object({ id });

export const createTopicSchema = z.object({ folderId: id, title: topicTitle });
export const updateTopicSchema = z
  .object({
    id,
    expectedVersion: z.number().int().min(1),
    title: topicTitle.optional(),
    content: z.unknown().optional(),
  })
  .refine((v) => v.title !== undefined || v.content !== undefined, "Nothing to update.");
export const reorderTopicsSchema = z.object({
  folderId: id,
  orderedIds: z.array(id).min(1).max(10_000),
});
export const moveTopicSchema = z.object({ id, folderId: id });

export const searchQuerySchema = z.string().trim().min(1).max(100);

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254),
  name: z.string().trim().max(100).optional(),
  password: z.string().min(12, "Password must be at least 12 characters.").max(200),
  role: z.enum(["ADMIN", "USER"]),
});
export const updateUserRoleSchema = z.object({ id, role: z.enum(["ADMIN", "USER"]) });
export const resetPasswordSchema = z.object({
  id,
  password: z.string().min(12, "Password must be at least 12 characters.").max(200),
});
