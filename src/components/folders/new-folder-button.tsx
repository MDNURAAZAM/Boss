"use client";

import { FolderPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFolderActions } from "@/components/folders/folder-actions";
import { useIsAdmin } from "@/components/viewer-context";

export function NewFolderButton({ size = "xs" }: { size?: "xs" | "default" }) {
  const isAdmin = useIsAdmin();
  const { create } = useFolderActions();
  if (!isAdmin) return null;
  return (
    <Button size={size} variant={size === "xs" ? "ghost" : "default"} onClick={() => create(null)}>
      <FolderPlus /> New folder
    </Button>
  );
}
