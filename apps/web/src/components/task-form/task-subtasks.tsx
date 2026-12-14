"use client";

import type { DragEndEvent, Modifier } from "@dnd-kit/core";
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
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { subtaskTotals, subtaskWhen } from "@kompose/state/subtasks";
import { useAtomValue } from "jotai";
import { ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

const alongTheList: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/**
 * A task's subtasks in its editor: tick one, open it, drag it to another
 * place, or add one with every field. Each is an ordinary task, saved at once.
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
  parent: TaskSelectDecoded;
  /** In their order (`subtasksOf`). */
  subtasks: TaskSelectDecoded[];
}) {
  const { reorderSubtasks, updateTask } = useTasks();
  const headingId = useId();
  // Its own context, as the checklist's, so a row's drag never reaches the
  // calendar's.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const done = subtasks.filter((task) => task.status === "done").length;
  const ids = subtasks.map(({ id }) => id);

  function move(from: number, to: number) {
    if (to < 0 || to >= ids.length || from === to) {
      return;
    }
    reorderSubtasks.mutate({
      parentTaskId: parent.id,
      subtaskIds: arrayMove(ids, from, to),
    });
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (over) {
      move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <h3
        className="text-muted-foreground mb-1 flex gap-1.5 text-xs font-medium"
        id={headingId}
      >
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
      <DndContext
        collisionDetection={closestCenter}
        modifiers={[alongTheList]}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul>
            {subtasks.map((subtask, index) => (
              <SubtaskRow
                key={subtask.id}
                onDone={(isDone) =>
                  updateTask.mutate({
                    id: subtask.id,
                    scope: "this",
                    task: { status: isDone ? "done" : "todo" },
                  })
                }
                onMove={(by) => move(index, index + by)}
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
  onDone,
  onMove,
  onOpen,
  task,
}: {
  onDone: (done: boolean) => void;
  /** One place up (-1) or down (1). */
  onMove: (by: -1 | 1) => void;
  onOpen: () => void;
  task: TaskSelectDecoded;
}) {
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

  function handleHandleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key] as -1 | 1 | undefined;
    if (!by) {
      return;
    }
    event.preventDefault();
    onMove(by);
  }

  return (
    <li
      className={cn(
        "hover:bg-muted/50 focus-within:bg-muted/50 relative flex items-center gap-2 rounded-md px-1",
        isDragging && "bg-muted z-10"
      )}
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(0, ${Math.round(transform.y)}px, 0)`
          : undefined,
        transition,
      }}
    >
      <Checkbox
        aria-label={`Done: ${task.title}`}
        checked={isDone}
        className="rounded-full"
        onCheckedChange={(checked) => onDone(checked === true)}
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
        onKeyDown={handleHandleKey}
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
  parent: TaskSelectDecoded;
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
