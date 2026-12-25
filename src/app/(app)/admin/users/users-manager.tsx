"use client";

import { useState, useTransition } from "react";
import { KeyRound, Loader2, MoreHorizontal, Shield, Trash2, User, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/components/confirm-dialog";
import { createUser, deleteUser, resetUserPassword, updateUserRole } from "@/actions/users";

type Row = { id: string; name: string | null; email: string; role: "ADMIN" | "USER"; createdAt: string };

export function UsersManager({ users, currentUserId }: { users: Row[]; currentUserId: string }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [resetFor, setResetFor] = useState<Row | null>(null);
  const confirm = useConfirm();

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <UserPlus /> Add user
        </Button>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {users.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-4 py-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
              {u.role === "ADMIN" ? <Shield className="size-4 text-brand" /> : <User className="size-4 text-muted-foreground" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {u.name || u.email}
                {u.id === currentUserId && <span className="ml-2 text-xs font-normal text-muted-foreground">(you)</span>}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{u.role === "ADMIN" ? "Admin" : "Reader"}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.email}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  disabled={u.id === currentUserId}
                  onSelect={async () => {
                    const role = u.role === "ADMIN" ? "USER" : "ADMIN";
                    const res = await updateUserRole({ id: u.id, role });
                    if (res.ok) toast.success(role === "ADMIN" ? "Promoted to admin" : "Changed to reader");
                    else toast.error(res.error);
                  }}
                >
                  <Shield /> {u.role === "ADMIN" ? "Make reader" : "Make admin"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setResetFor(u)}>
                  <KeyRound /> Reset password
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={u.id === currentUserId}
                  onSelect={async () => {
                    const ok = await confirm({
                      title: `Delete ${u.email}?`,
                      description: "They will lose access immediately. Notes are not affected.",
                      confirmLabel: "Delete user",
                      destructive: true,
                    });
                    if (!ok) return;
                    const res = await deleteUser({ id: u.id });
                    if (res.ok) toast.success("User deleted");
                    else toast.error(res.error);
                  }}
                >
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ResetPasswordDialog user={resetFor} onClose={() => setResetFor(null)} />
    </>
  );
}

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(o) => (onOpenChange(o), setError(null))}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(async () => {
              const res = await createUser({
                email: String(fd.get("email")),
                name: String(fd.get("name") || ""),
                password: String(fd.get("password")),
                role: fd.get("role") === "ADMIN" ? "ADMIN" : "USER",
              });
              if (!res.ok) return setError(res.error);
              toast.success("User created");
              onOpenChange(false);
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>Share the password with them securely; they can sign in right away.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="u-email">Email</Label>
            <Input id="u-email" name="email" type="email" required autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-name">Name (optional)</Label>
            <Input id="u-name" name="name" maxLength={100} autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-password">Password</Label>
            <Input id="u-password" name="password" type="password" required minLength={12} autoComplete="new-password" />
            <p className="text-xs text-muted-foreground">At least 12 characters.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-role">Role</Label>
            <select id="u-role" name="role" defaultValue="USER" className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm">
              <option value="USER">Reader (read-only)</option>
              <option value="ADMIN">Admin (full control)</option>
            </select>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Create user
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: Row | null; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && (onClose(), setError(null))}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get("password"));
            startTransition(async () => {
              const res = await resetUserPassword({ id: user!.id, password });
              if (!res.ok) return setError(res.error);
              toast.success("Password updated");
              onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>{user?.email}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="r-password">New password</Label>
            <Input id="r-password" name="password" type="password" required minLength={12} autoComplete="new-password" autoFocus />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Update password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
