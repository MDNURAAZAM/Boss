"use client";

import { useCallback, useEffect, useId, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { ChevronRight, Folder, FolderOpen, FolderPlus, MoreHorizontal, Move, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFolderActions } from "@/components/folders/folder-actions";
import { useIsAdmin } from "@/components/viewer-context";
import { moveFolder } from "@/actions/folders";
import { ancestorIds, buildTree, descendantIds, type TreeNode } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "notes:expanded-folders";
type DropPos = "before" | "inside" | "after";
type DropTarget = { id: string; pos: DropPos } | { id: "__root__"; pos: "inside" } | null;

export function FolderTree({ onNavigate }: { onNavigate?: () => void }) {
  const { folders } = useFolderActions();
  const isAdmin = useIsAdmin();
  const pathname = usePathname();
  const activeId = pathname.match(/^\/folders\/([^/?#]+)/)?.[1] ?? null;
  const tree = useMemo(() => buildTree(folders), [folders]);

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState(false);

  // Restore persisted expansion state after hydration (localStorage is a
  // browser-only external store; reading it during render would mismatch SSR).
  /* eslint-disable react-hooks/set-state-in-effect -- one-time sync from localStorage */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setExpanded((prev) => new Set([...prev, ...(JSON.parse(raw) as string[])]));
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Always reveal the active folder (adjusting state during render when it changes).
  const [revealed, setRevealed] = useState<string | null>(null);
  if (activeId && activeId !== revealed) {
    setRevealed(activeId);
    const ancestors = ancestorIds(folders, activeId);
    if (ancestors.some((a) => !expanded.has(a))) setExpanded(new Set([...expanded, ...ancestors]));
  }

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify([...expanded]));
  }, [expanded, loaded]);

  const toggle = useCallback((id: string, open?: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // ─── Drag & drop (admin only) ───────────────────────────────────────────
  const [dragging, setDragging] = useState<TreeNode | null>(null);
  const [drop, setDrop] = useState<DropTarget>(null);
  const [, startTransition] = useTransition();
  // Press-and-hold to start dragging: a click or a quick pointer sweep across
  // the tree can never move a folder by accident.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 6 } }),
  );
  // Stable id so dnd-kit's accessibility ids match between SSR and hydration.
  const dndId = useId();
  const forbidden = useMemo(
    () => (dragging ? new Set([dragging.id, ...descendantIds(folders, dragging.id)]) : new Set<string>()),
    [dragging, folders],
  );

  const computeDrop = (e: DragMoveEvent | DragEndEvent): DropTarget => {
    const over = e.over;
    if (!over) return null;
    if (over.id === "__root__") return { id: "__root__", pos: "inside" };
    if (forbidden.has(String(over.id))) return null;
    const pointerY = (e.activatorEvent as PointerEvent).clientY + e.delta.y;
    const { top, height } = over.rect;
    const ratio = (pointerY - top) / height;
    const pos: DropPos = ratio < 0.28 ? "before" : ratio > 0.72 ? "after" : "inside";
    return { id: String(over.id), pos };
  };

  const onDragEnd = (e: DragEndEvent) => {
    const target = computeDrop(e);
    const source = dragging;
    setDragging(null);
    setDrop(null);
    if (!source || !target) return;

    let parentId: string | null;
    let index: number | undefined;
    if (target.id === "__root__") {
      parentId = null;
    } else if (target.pos === "inside") {
      parentId = target.id;
      toggle(target.id, true);
    } else {
      const over = folders.find((f) => f.id === target.id);
      if (!over) return;
      parentId = over.parentId;
      const siblings = folders
        .filter((f) => f.parentId === parentId && f.id !== source.id)
        .sort((a, b) => a.position - b.position);
      const i = siblings.findIndex((f) => f.id === over.id);
      index = target.pos === "before" ? i : i + 1;
    }
    if (parentId === source.parentId && index === undefined) return;

    // Remember where it was so the move can be undone.
    const previousParent = source.parentId;
    const previousIndex = folders
      .filter((f) => f.parentId === previousParent)
      .sort((a, b) => a.position - b.position)
      .findIndex((f) => f.id === source.id);
    const targetName = parentId ? folders.find((f) => f.id === parentId)?.name : null;

    startTransition(async () => {
      const res = await moveFolder({ id: source.id, parentId, index });
      if (!res.ok) return void toast.error(res.error);
      toast.success(
        parentId === previousParent
          ? `Reordered “${source.name}”`
          : `Moved “${source.name}” ${targetName ? `into “${targetName}”` : "to the top level"}`,
        {
          action: {
            label: "Undo",
            onClick: async () => {
              const undo = await moveFolder({ id: source.id, parentId: previousParent, index: Math.max(previousIndex, 0) });
              if (undo.ok) toast.success("Move undone");
              else toast.error(undo.error);
            },
          },
        },
      );
    });
  };

  if (tree.length === 0) {
    return <p className="px-3 py-6 text-center text-sm text-muted-foreground">No folders yet</p>;
  }

  const content = (
    <ul role="tree" aria-label="Folders" className="space-y-px">
      {tree.map((node) => (
        <TreeItem
          key={node.id}
          node={node}
          depth={0}
          activeId={activeId}
          expanded={expanded}
          toggle={toggle}
          onNavigate={onNavigate}
          drop={drop}
          isAdmin={isAdmin}
          forbidden={forbidden}
        />
      ))}
    </ul>
  );

  if (!isAdmin) return content;

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      onDragStart={(e: DragStartEvent) => setDragging(folders.find((f) => f.id === e.active.id) as TreeNode)}
      onDragMove={(e) => setDrop(computeDrop(e))}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragging(null);
        setDrop(null);
      }}
    >
      {content}
      <RootDropZone visible={!!dragging} active={drop?.id === "__root__"} />
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <div className="flex items-center gap-2 rounded-md border bg-popover px-3 py-1.5 text-sm shadow-lg">
            <Folder className="size-4 text-brand" /> {dragging.name}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function RootDropZone({ visible, active }: { visible: boolean; active: boolean }) {
  const { setNodeRef } = useDroppable({ id: "__root__" });
  if (!visible) return null;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "mt-2 rounded-md border border-dashed px-3 py-2 text-center text-xs text-muted-foreground transition-colors",
        active && "border-brand bg-brand-soft text-brand",
      )}
    >
      Drop here to move to top level
    </div>
  );
}

type ItemProps = {
  node: TreeNode;
  depth: number;
  activeId: string | null;
  expanded: Set<string>;
  toggle: (id: string, open?: boolean) => void;
  onNavigate?: () => void;
  drop: DropTarget;
  isAdmin: boolean;
  forbidden: Set<string>;
};

function TreeItem(props: ItemProps) {
  const { node, depth, activeId, expanded, toggle, onNavigate, drop, isAdmin, forbidden } = props;
  const isOpen = expanded.has(node.id);
  const hasChildren = node.children.length > 0;
  const isActive = node.id === activeId;

  const drag = useDraggable({ id: node.id, disabled: !isAdmin });
  const dropZone = useDroppable({ id: node.id, disabled: !isAdmin });
  const dropPos = drop && drop.id === node.id ? drop.pos : null;

  const row = (
    <div
      ref={(el) => {
        drag.setNodeRef(el);
        dropZone.setNodeRef(el);
      }}
      {...(isAdmin ? drag.attributes : {})}
      {...(isAdmin ? drag.listeners : {})}
      role="presentation"
      className={cn(
        "group relative flex h-8 items-center gap-1 rounded-md pr-1 text-sm transition-colors select-none",
        isActive ? "bg-brand-soft font-medium text-brand" : "text-foreground/85 hover:bg-muted",
        drag.isDragging && "opacity-40",
        dropPos === "inside" && "bg-brand-soft ring-1 ring-brand",
        forbidden.has(node.id) && drop && "cursor-not-allowed",
      )}
      style={{ paddingLeft: 4 + depth * 14 }}
    >
      {dropPos === "before" && <span className="absolute inset-x-1 -top-px h-0.5 rounded bg-brand" />}
      {dropPos === "after" && <span className="absolute inset-x-1 -bottom-px h-0.5 rounded bg-brand" />}
      <button
        type="button"
        aria-label={isOpen ? "Collapse" : "Expand"}
        onClick={() => toggle(node.id)}
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-foreground/5",
          !hasChildren && "invisible",
        )}
      >
        <ChevronRight className={cn("size-3.5 transition-transform duration-150", isOpen && "rotate-90")} />
      </button>
      <Link
        href={`/folders/${node.id}`}
        onClick={onNavigate}
        className="flex min-w-0 flex-1 items-center gap-2 py-1 outline-none focus-visible:underline"
        draggable={false}
      >
        {isOpen && hasChildren ? (
          <FolderOpen className={cn("size-4 shrink-0", isActive ? "text-brand" : "text-muted-foreground")} />
        ) : (
          <Folder className={cn("size-4 shrink-0", isActive ? "text-brand" : "text-muted-foreground")} />
        )}
        <span className="truncate">{node.name}</span>
      </Link>
      {node.topicCount > 0 && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums group-hover:hidden">{node.topicCount}</span>
      )}
      {isAdmin && <FolderMenu node={node} onExpand={() => toggle(node.id, true)} />}
    </div>
  );

  return (
    <li role="treeitem" aria-expanded={hasChildren ? isOpen : undefined} aria-selected={isActive}>
      {isAdmin ? <FolderContextMenu node={node} onExpand={() => toggle(node.id, true)}>{row}</FolderContextMenu> : row}
      {hasChildren && isOpen && (
        <ul role="group" className="space-y-px">
          {node.children.map((child) => (
            <TreeItem key={child.id} {...props} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function useMenuItems(node: TreeNode, onExpand: () => void) {
  const actions = useFolderActions();
  return [
    { icon: FolderPlus, label: "New subfolder", run: () => (onExpand(), actions.create(node.id)) },
    { icon: Pencil, label: "Rename", run: () => actions.rename(node) },
    { icon: Move, label: "Move to…", run: () => actions.move(node) },
    { icon: Trash2, label: "Delete", run: () => actions.remove(node), destructive: true },
  ];
}

function FolderMenu({ node, onExpand }: { node: TreeNode; onExpand: () => void }) {
  const items = useMenuItems(node, onExpand);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${node.name}`}
          onPointerDown={(e) => e.stopPropagation()}
          className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-foreground/5 focus-visible:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {items.map((item, i) => (
          <span key={item.label}>
            {i === items.length - 1 && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={item.run} variant={item.destructive ? "destructive" : "default"}>
              <item.icon /> {item.label}
            </DropdownMenuItem>
          </span>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FolderContextMenu({ node, onExpand, children }: { node: TreeNode; onExpand: () => void; children: React.ReactNode }) {
  const items = useMenuItems(node, onExpand);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        {items.map((item, i) => (
          <span key={item.label}>
            {i === items.length - 1 && <ContextMenuSeparator />}
            <ContextMenuItem onSelect={item.run} variant={item.destructive ? "destructive" : "default"}>
              <item.icon /> {item.label}
            </ContextMenuItem>
          </span>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}
