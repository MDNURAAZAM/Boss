"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis } from "@/lib/dnd-modifiers";
import { ChevronsDownUp, ChevronsUpDown, FileText, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NameDialog, useFolderActions } from "@/components/folders/folder-actions";
import { TopicItem, type TopicData } from "@/components/topics/topic-item";
import { useIsAdmin } from "@/components/viewer-context";
import { createTopic, reorderTopics } from "@/actions/topics";
import { useOnline } from "@/hooks/use-online";

export function TopicList({ folderId, initialTopics }: { folderId: string; initialTopics: TopicData[] }) {
  const isAdmin = useIsAdmin();
  const online = useOnline();
  const { folders } = useFolderActions();
  const searchParams = useSearchParams();
  const target = searchParams.get("topic");

  const [topics, setTopics] = useState(initialTopics);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(target ? [target] : []));
  const [creating, setCreating] = useState(false);
  const [, startTransition] = useTransition();

  // Accept fresh server data (after revalidation); items keep their own editor state.
  const [serverTopics, setServerTopics] = useState(initialTopics);
  if (serverTopics !== initialTopics) {
    setServerTopics(initialTopics);
    setTopics(initialTopics);
  }

  // Opening a search result: expand (TopicItem scrolls itself into view).
  const [seenTarget, setSeenTarget] = useState(target);
  if (target !== seenTarget) {
    setSeenTarget(target);
    if (target && !expanded.has(target)) setExpanded(new Set([...expanded, target]));
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Stable id so dnd-kit's accessibility ids match between SSR and hydration.
  const dndId = useId();

  const ids = useMemo(() => topics.map((t) => t.id), [topics]);
  const allOpen = topics.length > 0 && topics.every((t) => expanded.has(t.id));

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const previous = topics;
    const next = arrayMove(topics, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    setTopics(next);
    startTransition(async () => {
      const res = await reorderTopics({ folderId, orderedIds: next.map((t) => t.id) });
      if (!res.ok) {
        setTopics(previous);
        toast.error(res.error);
      }
    });
  };

  const remove = (id: string) => setTopics((prev) => prev.filter((t) => t.id !== id));

  const header = (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">
        {topics.length} {topics.length === 1 ? "topic" : "topics"}
      </h2>
      <div className="flex items-center gap-1">
        {topics.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(allOpen ? new Set() : new Set(ids))}
          >
            {allOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
            <span className="hidden sm:inline">{allOpen ? "Collapse all" : "Expand all"}</span>
          </Button>
        )}
        {isAdmin && (
          <Button size="sm" onClick={() => setCreating(true)} disabled={!online}>
            <Plus /> New topic
          </Button>
        )}
      </div>
    </div>
  );

  const createDialog = isAdmin && (
    <NameDialog
      key={String(creating)}
      open={creating}
      title="New topic"
      label="Title"
      initial=""
      submitLabel="Create"
      onClose={() => setCreating(false)}
      onSubmit={async (title) => {
        const res = await createTopic({ folderId, title });
        if (!res.ok) return res.error;
        const t = res.data;
        setTopics((prev) => [
          ...prev,
          { id: t.id, title: t.title, content: t.content as TopicData["content"], version: t.version, updatedAt: t.updatedAt, wordCount: 0, images: [] },
        ]);
        setExpanded((prev) => new Set([...prev, t.id]));
        setCreating(false);
        toast.success("Topic created");
      }}
    />
  );

  if (topics.length === 0) {
    return (
      <section>
        {header}
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-muted">
            <FileText className="size-5 text-muted-foreground" />
          </span>
          <div>
            <p className="font-medium">No topics in this folder yet</p>
            <p className="text-sm text-muted-foreground">
              {isAdmin ? "Create the first topic to start writing notes." : "Check back later — nothing has been added here yet."}
            </p>
          </div>
          {isAdmin && (
            <Button size="sm" onClick={() => setCreating(true)} disabled={!online}>
              <Plus /> New topic
            </Button>
          )}
        </div>
        {createDialog}
      </section>
    );
  }

  const items = topics.map((t) =>
    isAdmin ? (
      <SortableTopic
        key={t.id}
        topic={t}
        folderId={folderId}
        open={expanded.has(t.id)}
        onToggle={() => toggle(t.id)}
        folders={folders}
        highlight={t.id === target}
        onRemoved={remove}
        disabled={!online}
      />
    ) : (
      <TopicItem
        key={t.id}
        topic={t}
        folderId={folderId}
        open={expanded.has(t.id)}
        onToggle={() => toggle(t.id)}
        isAdmin={false}
        folders={folders}
        highlight={t.id === target}
        onRemoved={remove}
      />
    ),
  );

  return (
    <section>
      {header}
      {isAdmin ? (
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis]}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">{items}</div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="space-y-2">{items}</div>
      )}
      {createDialog}
    </section>
  );
}

function SortableTopic(
  props: Omit<React.ComponentProps<typeof TopicItem>, "isAdmin" | "dragHandle"> & { disabled: boolean },
) {
  const { disabled, ...rest } = props;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: props.topic.id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 20 : undefined, position: "relative" }}
      className={isDragging ? "opacity-80" : undefined}
    >
      <TopicItem {...rest} isAdmin dragHandle={{ ...attributes, ...listeners, ref: setActivatorNodeRef }} />
    </div>
  );
}
