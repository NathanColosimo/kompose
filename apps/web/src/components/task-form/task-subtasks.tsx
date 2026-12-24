"use client";

import type { DragEndEvent } from "@dnd-kit/core";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { subtaskTotals, subtaskWhen } from "@kompose/state/subtasks";
import { useAtomValue } from "jotai";
import { ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { placeInList, sortAnnouncements } from "@/lib/drag-announcements";
import { moveByArrow } from "@/lib/move-by-arrow";
import { cn } from "@/lib/utils";

/**
 * A task's subtasks in its editor: tick one, open it, drag it to another
 * place, or add one. Each is an ordinary task, saved at once.
 */
export function TaskSubtasks({
  onAdd,
  onOpen,
  parent,
  subtasks,
}: {
  /** Open the form for a new subtask. */
  onAdd: () => void;
  onOpen: (taskId: string) => void;
  parent: Task;
  /** In their order (`subtasksOf`). */
  subtasks: Task[];
}) {
  const { reorderSubtasks } = useTaskMutations();
  // Its own context, as the checklist's, so a row's drag never reaches the
  // calendar's.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const done = subtasks.filter((task) => task.status === "done").length;
  const ids = subtasks.map(({ id }) => id);
  /** For a screen reader, after an arrow key. */
  const [movedTo, setMovedTo] = useState("");

  function move(from: number, to: number) {
    reorderSubtasks.mutate({
      parentTaskId: parent.id,
      subtaskIds: arrayMove(ids, from, to),
    });
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (over && over.id !== active.id) {
      move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    }
  }

  return (
    <section aria-label="Subtasks">
      <h3 className="text-muted-foreground mb-1 flex gap-1.5 text-xs font-medium">
        Subtasks
        {subtasks.length > 0 ? (
          <>
            <span className="tabular-nums">
              {done}/{subtasks.length}
            </span>
            <span className="ml-auto font-normal tabular-nums">
              {subtaskTotals(parent, subtasks)}
            </span>
          </>
        ) : null}
      </h3>
      <span className="sr-only" role="status">
        {movedTo}
      </span>
      <DndContext
        accessibility={{
          announcements: sortAnnouncements(
            subtasks.map(({ id, title }) => ({
              id,
              name: title || "(No title)",
            }))
          ),
        }}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul>
            {subtasks.map((subtask, index) => (
              <SubtaskRow
                key={subtask.id}
                onMove={(by) => {
                  const to = index + by;
                  if (subtasks[to]) {
                    move(index, to);
                    setMovedTo(
                      placeInList(
                        subtask.title || "(No title)",
                        to,
                        subtasks.length
                      )
                    );
                  }
                }}
                onOpen={() => onOpen(subtask.id)}
                task={subtask}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <button
        className="text-muted-foreground hover:text-foreground hover:bg-muted/50 focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm outline-none focus-visible:ring-2"
        onClick={onAdd}
        type="button"
      >
        <Plus aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        Add subtask
      </button>
    </section>
  );
}

function SubtaskRow({
  onMove,
  onOpen,
  task,
}: {
  /** One place up (-1) or down (1). */
  onMove: (by: -1 | 1) => void;
  onOpen: () => void;
  task: Task;
}) {
  const { updateTask } = useTaskMutations();
  const {
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: task.id });
  const when = subtaskWhen(
    task,
    useAtomValue(todayPlainDateAtom),
    useAtomValue(timezoneAtom)
  );
  const isDone = task.status === "done";
  const title = task.title || "(No title)";

  return (
    <li
      className={cn(
        "hover:bg-muted/50 focus-within:bg-muted/50 relative flex items-center gap-2 rounded-md px-1",
        isDragging && "bg-muted z-10"
      )}
      data-dragging={isDragging || undefined}
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(0, ${Math.round(transform.y)}px, 0)`
          : undefined,
        transition,
      }}
    >
      <Checkbox
        aria-label={`Done: ${title}`}
        checked={isDone}
        className="rounded-full"
        onCheckedChange={(checked) =>
          updateTask.mutate({
            id: task.id,
            scope: "this",
            task: { status: checked === true ? "done" : "todo" },
          })
        }
      />
      <button
        aria-label={`Open ${title}`}
        className="focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-left text-sm outline-none focus-visible:ring-2"
        onClick={onOpen}
        type="button"
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            isDone && "text-muted-foreground line-through"
          )}
        >
          {title}
        </span>
        {when ? (
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {when}
          </span>
        ) : null}
        <ChevronRight
          aria-hidden
          className="text-muted-foreground size-3.5 shrink-0"
        />
      </button>
      <button
        {...listeners}
        aria-keyshortcuts="ArrowUp ArrowDown"
        aria-label={`Reorder ${title}`}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 cursor-grab touch-none rounded-sm p-0.5 outline-none focus-visible:ring-2 active:cursor-grabbing"
        onKeyDown={(event) => moveByArrow(event, onMove)}
        ref={setActivatorNodeRef}
        title="Drag, or press ↑ or ↓, to reorder"
        type="button"
      >
        <GripVertical className="size-3.5" />
      </button>
    </li>
  );
}

/** "‹ In English project 4": back to a subtask's parent. */
export function SubtaskParentLink({
  onOpen,
  parent,
}: {
  onOpen: (taskId: string) => void;
  parent: Task;
}) {
  return (
    <button
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 -mt-1 flex max-w-full items-center gap-1 rounded-sm text-xs outline-none focus-visible:ring-2"
      onClick={() => onOpen(parent.id)}
      type="button"
    >
      <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">In {parent.title || "(No title)"}</span>
    </button>
  );
}
