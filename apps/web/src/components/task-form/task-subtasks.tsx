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
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { subtaskTotals, subtaskWhen } from "@kompose/state/subtasks";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useAtomValue } from "jotai";
import { ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import type { RefObject } from "react";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import { cn } from "@/lib/utils";
import { FIELD } from "./task-checklist";
import { readNewSubtask } from "./task-reading";

/**
 * The line a new subtask is typed on. Its words stay there until Enter, or
 * until the editor's Save or Mark done takes them along with `add`.
 */
export function useNewSubtask(
  parent: Task,
  editedDates: Pick<Task, "dueDate" | "startDate">
) {
  const { createTask } = useTaskMutations();
  const { tagsQuery } = useTags();
  const today = useAtomValue(todayPlainDateAtom);
  const [typed, setTyped] = useState("");
  const text = typed.trim();
  const magic = useMagicTask(
    text,
    (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name }))
  );
  const { linkMetaMap: linkMeta } = useTaskLinkMetadata(
    magic.parse.task?.links ?? []
  );
  const read = (parsed: ParsedTask | null) =>
    readNewSubtask({
      linkMeta,
      parentDates: [{ ...editedDates, title: parent.title }, parent],
      parsed,
      text,
      today,
    });

  return {
    add() {
      if (!text) {
        return;
      }
      const create = (parsed: ParsedTask | null) => {
        const { values } = read(parsed);
        createTask.mutate({
          ...values,
          description: values.description.trim() || null,
          parentTaskId: parent.id,
        });
      };
      if (magic.parse.status === "done") {
        create(magic.parse.task);
      } else {
        magic.resolve().then(create);
      }
      setTyped("");
    },
    /** What Enter would add, and why it isn't on the day that was typed. */
    draft: text ? read(magic.parse.task) : null,
    setTyped,
    typed,
  };
}

/**
 * A task's subtasks in its editor: tick one, open it, drag it to another
 * place, or add one. Each is an ordinary task, saved at once.
 */
export function TaskSubtasks({
  fieldRef,
  newSubtask,
  onOpen,
  parent,
  subtasks,
}: {
  /** Of the line for a new one. */
  fieldRef: RefObject<HTMLInputElement | null>;
  newSubtask: ReturnType<typeof useNewSubtask>;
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
  const { draft } = newSubtask;
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (over && over.id !== active.id) {
      reorderSubtasks.mutate({
        parentTaskId: parent.id,
        subtaskIds: arrayMove(
          ids,
          ids.indexOf(String(active.id)),
          ids.indexOf(String(over.id))
        ),
      });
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
      <DndContext
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul>
            {subtasks.map((subtask) => (
              <SubtaskRow
                key={subtask.id}
                onOpen={() => onOpen(subtask.id)}
                task={subtask}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div className="relative flex items-center gap-2 px-1">
        <Plus
          aria-hidden
          className="text-muted-foreground size-4 shrink-0"
          strokeWidth={1.75}
        />
        <input
          aria-label="Add subtask"
          className={cn("peer", FIELD)}
          onChange={(event) => newSubtask.setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              event.nativeEvent.isComposing ||
              // Saves the editor, which takes the line along.
              event.metaKey ||
              event.ctrlKey
            ) {
              return;
            }
            // Enter adds it and leaves the line ready for the next.
            event.preventDefault();
            newSubtask.add();
          }}
          placeholder="Add subtask"
          ref={fieldRef}
          value={newSubtask.typed}
        />
        {draft ? (
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {subtaskWhen(draft.values, today, timeZone)}
          </span>
        ) : null}
        {/* Over the next row: one of its own would push the rest down in the
            middle of a word. Not yet at "fri": "frida" isn't a day. */}
        <p
          className="bg-popover text-muted-foreground pointer-events-none absolute top-full left-7 z-1 mt-1 rounded-md border px-1.5 py-0.5 text-xs text-balance transition-opacity delay-300 duration-150 peer-not-focus:hidden empty:opacity-0 empty:transition-none"
          role="status"
        >
          {draft?.refusal}
        </p>
      </div>
    </section>
  );
}

function SubtaskRow({ onOpen, task }: { onOpen: () => void; task: Task }) {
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
        aria-label={`Reorder ${title}`}
        className="text-muted-foreground hover:text-foreground shrink-0 cursor-grab touch-none rounded-sm p-0.5 active:cursor-grabbing"
        ref={setActivatorNodeRef}
        tabIndex={-1}
        title="Drag to reorder"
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
