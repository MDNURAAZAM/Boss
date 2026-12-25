import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { AppError, type ActionResult } from "@/lib/errors";

/**
 * Wraps a server-action body: converts known errors into a typed result and
 * never leaks internal error details (stack traces, SQL) to the client.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as ActionResult<T>;
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message, code: err.code };
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Invalid input.", code: "VALIDATION" };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2025") return { ok: false, error: "Item not found.", code: "NOT_FOUND" };
      if (err.code === "P2003") return { ok: false, error: "Related item not found.", code: "NOT_FOUND" };
    }
    console.error("[action] unexpected error", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
