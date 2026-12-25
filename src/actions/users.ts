"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/authz";
import { runAction } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { createUserSchema, deleteSchema, resetPasswordSchema, updateUserRoleSchema } from "@/lib/validation";

const refresh = () => revalidatePath("/admin/users");

export async function createUser(input: { email: string; name?: string; password: string; role: "ADMIN" | "USER" }) {
  return runAction(async () => {
    await requireAdmin();
    const { email, name, password, role } = createUserSchema.parse(input);
    const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (exists) throw new AppError("A user with this email already exists.", "CONFLICT");
    const user = await db.user.create({
      data: { email, name: name || null, role, passwordHash: await bcrypt.hash(password, 12) },
      select: { id: true },
    });
    refresh();
    return user;
  });
}

export async function updateUserRole(input: { id: string; role: "ADMIN" | "USER" }) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { id, role } = updateUserRoleSchema.parse(input);
    if (id === admin.id && role !== "ADMIN") {
      throw new AppError("You cannot remove your own admin role.");
    }
    await db.user.update({ where: { id }, data: { role } });
    refresh();
  });
}

export async function resetUserPassword(input: { id: string; password: string }) {
  return runAction(async () => {
    await requireAdmin();
    const { id, password } = resetPasswordSchema.parse(input);
    await db.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(password, 12) } });
  });
}

export async function deleteUser(input: { id: string }) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { id } = deleteSchema.parse(input);
    if (id === admin.id) throw new AppError("You cannot delete your own account.");
    await db.user.delete({ where: { id } });
    refresh();
  });
}
