import "server-only";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Role } from "@/generated/prisma/enums";

export type Viewer = { id: string; name: string | null; email: string; role: Role };

/**
 * Resolves the signed-in user from the session AND the database.
 * The role always comes from the DB, never from the (client-held) JWT, so a
 * demoted or deleted account loses its rights immediately.
 * Memoised per request.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await db.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, role: true },
  });
  return user ?? null;
});

/** Any authenticated user (read access). */
export async function requireUser(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new AppError("You must be signed in.", "UNAUTHENTICATED");
  return viewer;
}

/** Admin only — call at the top of EVERY write operation. */
export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireUser();
  if (viewer.role !== "ADMIN") {
    throw new AppError("You do not have permission to do that.", "FORBIDDEN");
  }
  return viewer;
}
