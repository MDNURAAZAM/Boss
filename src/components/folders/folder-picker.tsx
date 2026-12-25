"use client";

import { useMemo, useState } from "react";
import { Folder, Home, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { buildTree, flattenTree, type FlatFolder } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";

/** Scrollable, filterable folder list. `null` value = root level. */
export function FolderPicker({
  folders,
  value,
  onChange,
  disabledIds,
  allowRoot = true,
}: {
  folders: FlatFolder[];
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  disabledIds?: Set<string>;
  allowRoot?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const items = useMemo(() => flattenTree(buildTree(folders)), [folders]);
  const q = filter.trim().toLowerCase();
  const visible = q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Filter folders…" value={filter} onChange={(e) => setFilter(e.target.value)} className="pl-8" />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border p-1" role="listbox">
        {allowRoot && !q && (
          <PickerRow selected={value === null} onClick={() => onChange(null)} depth={0}>
            <Home className="size-4 text-muted-foreground" /> Top level
          </PickerRow>
        )}
        {visible.map((f) => (
          <PickerRow
            key={f.id}
            depth={q ? 0 : f.depth + (allowRoot ? 1 : 0)}
            selected={value === f.id}
            disabled={disabledIds?.has(f.id)}
            onClick={() => onChange(f.id)}
          >
            <Folder className="size-4 text-muted-foreground" />
            <span className="truncate">{f.name}</span>
          </PickerRow>
        ))}
        {visible.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">No folders found</p>}
      </div>
    </div>
  );
}

function PickerRow({
  children,
  depth,
  selected,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  depth: number;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      disabled={disabled}
      onClick={onClick}
      style={{ paddingLeft: 8 + depth * 16 }}
      className={cn(
        "flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-sm transition-colors",
        selected ? "bg-brand-soft font-medium text-brand" : "hover:bg-muted",
        disabled && "cursor-not-allowed opacity-40 hover:bg-transparent",
      )}
    >
      {children}
    </button>
  );
}
