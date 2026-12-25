"use client";

import { FolderPlus, MoreHorizontal, Move, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFolderActions } from "@/components/folders/folder-actions";
import { useIsAdmin } from "@/components/viewer-context";
import { useOnline } from "@/hooks/use-online";

export function FolderHeaderActions({ folder }: { folder: { id: string; name: string; parentId: string | null } }) {
  const isAdmin = useIsAdmin();
  const online = useOnline();
  const actions = useFolderActions();
  if (!isAdmin) return null;

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button variant="outline" size="sm" onClick={() => actions.create(folder.id)} disabled={!online}>
        <FolderPlus /> <span className="hidden sm:inline">Subfolder</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Folder actions" disabled={!online}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => actions.rename(folder)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => actions.move(folder)}>
            <Move /> Move to…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(folder)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
