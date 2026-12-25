"use client";

import { createContext, useContext, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirm } from "@/components/confirm-dialog";
import { FolderPicker } from "@/components/folders/folder-picker";
import { createFolder, deleteFolder, moveFolder, renameFolder } from "@/actions/folders";
import { descendantIds, type FlatFolder } from "@/lib/folder-tree";

type Target = { id: string; name: string; parentId: string | null };

type Api = {
  folders: FlatFolder[];
  create: (parentId: string | null) => void;
  rename: (folder: Target) => void;
  move: (folder: Target) => void;
  remove: (folder: Target) => Promise<void>;
};

const FolderActionsContext = createContext<Api | null>(null);

export function useFolderActions() {
  const ctx = useContext(FolderActionsContext);
  if (!ctx) throw new Error("useFolderActions must be used inside FolderActionsProvider");
  return ctx;
}

type DialogState =
  | { kind: "create"; parentId: string | null }
  | { kind: "rename"; folder: Target }
  | { kind: "move"; folder: Target }
  | null;

/** Owns the create / rename / move / delete folder dialogs (admin only). */
export function FolderActionsProvider({ folders, children }: { folders: FlatFolder[]; children: React.ReactNode }) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const confirm = useConfirm();
  const router = useRouter();
  const pathname = usePathname();

  const api = useMemo<Api>(
    () => ({
      folders,
      create: (parentId) => setDialog({ kind: "create", parentId }),
      rename: (folder) => setDialog({ kind: "rename", folder }),
      move: (folder) => setDialog({ kind: "move", folder }),
      remove: async (folder) => {
        const nested = descendantIds(folders, folder.id).size;
        const ok = await confirm({
          title: `Delete “${folder.name}”?`,
          description: (
            <>
              This permanently deletes the folder
              {nested > 0 ? `, its ${nested} subfolder${nested === 1 ? "" : "s"}` : ""} and every topic and image
              inside it. This cannot be undone.
            </>
          ),
          confirmLabel: "Delete folder",
          destructive: true,
        });
        if (!ok) return;
        const res = await deleteFolder({ id: folder.id });
        if (!res.ok) return void toast.error(res.error);
        toast.success("Folder deleted");
        // If we were inside the deleted subtree, go up.
        const gone = new Set([folder.id, ...descendantIds(folders, folder.id)]);
        const current = pathname.match(/^\/folders\/([^/]+)/)?.[1];
        if (current && gone.has(current)) {
          router.push(folder.parentId ? `/folders/${folder.parentId}` : "/");
        }
      },
    }),
    [folders, confirm, pathname, router],
  );

  return (
    <FolderActionsContext.Provider value={api}>
      {children}
      <NameDialog
        key={dialog?.kind === "create" ? `c-${dialog.parentId}` : dialog?.kind === "rename" ? `r-${dialog.folder.id}` : "none"}
        open={dialog?.kind === "create" || dialog?.kind === "rename"}
        title={dialog?.kind === "rename" ? "Rename folder" : dialog?.kind === "create" && dialog.parentId ? "New subfolder" : "New folder"}
        description={
          dialog?.kind === "create" && dialog.parentId
            ? `Inside “${folders.find((f) => f.id === dialog.parentId)?.name ?? ""}”`
            : undefined
        }
        initial={dialog?.kind === "rename" ? dialog.folder.name : ""}
        submitLabel={dialog?.kind === "rename" ? "Save" : "Create"}
        onClose={() => setDialog(null)}
        onSubmit={async (name) => {
          if (dialog?.kind === "rename") {
            const res = await renameFolder({ id: dialog.folder.id, name });
            if (!res.ok) return res.error;
            toast.success("Folder renamed");
          } else if (dialog?.kind === "create") {
            const res = await createFolder({ name, parentId: dialog.parentId });
            if (!res.ok) return res.error;
            toast.success("Folder created");
            router.push(`/folders/${res.data.id}`);
          }
          setDialog(null);
        }}
      />
      {dialog?.kind === "move" && (
        <MoveFolderDialog folder={dialog.folder} folders={folders} onClose={() => setDialog(null)} />
      )}
    </FolderActionsContext.Provider>
  );
}

export function NameDialog({
  open,
  title,
  description,
  label = "Name",
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  label?: string;
  initial: string;
  submitLabel: string;
  /** Return an error message to keep the dialog open. */
  onSubmit: (value: string) => Promise<string | void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = value.trim();
            if (!v) return setError(`${label} is required.`);
            startTransition(async () => {
              const err = await onSubmit(v);
              if (err) setError(err);
            });
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="name-input">{label}</Label>
            <Input
              id="name-input"
              autoFocus
              value={value}
              maxLength={200}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              aria-invalid={!!error}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveFolderDialog({ folder, folders, onClose }: { folder: Target; folders: FlatFolder[]; onClose: () => void }) {
  const [target, setTarget] = useState<string | null | undefined>(undefined);
  const [pending, startTransition] = useTransition();
  const disabled = useMemo(() => new Set([folder.id, ...descendantIds(folders, folder.id)]), [folder.id, folders]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move “{folder.name}”</DialogTitle>
          <DialogDescription>Choose a new location. Subfolders and topics move with it.</DialogDescription>
        </DialogHeader>
        <FolderPicker folders={folders} value={target} onChange={setTarget} disabledIds={disabled} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={target === undefined || target === folder.parentId || pending}
            onClick={() =>
              startTransition(async () => {
                const res = await moveFolder({ id: folder.id, parentId: target ?? null });
                if (!res.ok) return void toast.error(res.error);
                toast.success("Folder moved");
                onClose();
              })
            }
          >
            {pending && <Loader2 className="animate-spin" />}
            Move here
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
