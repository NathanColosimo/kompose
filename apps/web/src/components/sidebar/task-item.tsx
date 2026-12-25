"use client";

import { useDraggable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { taskAtomFamily } from "@kompose/state/atoms/kept-rows";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { checklistProgress } from "@kompose/state/checklist";
import {
  formatDuration,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarClock,
  CalendarDays,
  Clock,
  CornerDownRight,
  ListChecks,
  ListTree,
} from "lucide-react";
import { memo, useRef } from "react";
import { Temporal } from "temporal-polyfill";
import { ownPresses } from "@/components/calendar/dnd/helpers";
import { onSpace, useToggleDone } from "@/hooks/use-toggle-done";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { useIsTaskSelected } from "@/state/task-selection";
import { TagGlyph } from "../tags/tag-glyph";
import { TaskActionMenu } from "../task-form/task-action-menu";
import { TaskEditPopover } from "../task-form/task-edit-popover";
import { Checkbox } from "../ui/checkbox";

interface TaskItemProps {
  /** A tag not to show, because the list is already that tag's. */
  hiddenTagId?: string;
  /** The task as it was listed: a row that stays put shows it as it is now. */
  task: Task;
}

export const TaskItem = memo(function TaskItemInner({
  hiddenTagId,
  task: listed,
}: TaskItemProps) {
  const task = useAtomValue(taskAtomFamily(listed.id)) ?? listed;
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    data: {
      task,
      type: "task",
    },
    id: `task-${task.id}`,
  });

  const toggleDone = useToggleDone();
  const takeSpace = onSpace(() => toggleDone(task));
  const editorButtonRef = useRef<HTMLButtonElement>(null);

  const scheduledZdt =
    task.startDate && task.startTime
      ? task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone })
      : null;

  const isDone = task.status === "done";
  const isSelected = useIsTaskSelected(task.id);
  const checklist = checklistProgress(task.description);
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const isPastDue =
    !isDone &&
    task.dueDate !== null &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;

  // The row drags (pointer only); its checkbox and the button that opens
  // the editor sit side by side, so neither control holds the other. The
  // button's ::after stretches over the row, so a click anywhere opens it,
  // and the button reaches the row's right edge, where the editor opens.
  return (
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      isSelected={isSelected}
      surface="sidebar"
      task={task}
    >
      <div
        className={cn(
          "group relative flex cursor-grab items-start gap-2.5 rounded-md py-2 pl-2 transition-colors",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          // While its menu is open, so one sees whose it is.
          "data-[selected=false]:data-[state=open]:bg-sidebar-accent",
          // The strip tells it from a row under the pointer. Forced colors show
          // neither that nor the background.
          "data-[selected=true]:bg-primary/7 data-[selected=true]:hover:bg-primary/12",
          "data-[selected=true]:shadow-[inset_3px_0_0_var(--muted-foreground)]",
          "-outline-offset-1 forced-colors:data-[selected=true]:outline-1",
          // Hide original when dragging - DragOverlay shows the preview
          isDragging ? "opacity-0" : ""
        )}
        data-list-row={task.id}
        data-selected={isSelected}
        ref={setNodeRef}
        {...ownPresses(listeners)}
      >
        <Checkbox
          aria-label={`Done: ${task.title}`}
          checked={isDone}
          className="border-muted-foreground group-hover:border-foreground pointer-coarse:group-data-[selected=true]:border-primary pointer-coarse:group-data-[selected=true]:bg-primary z-10 mt-0.5 size-4 shrink-0 cursor-pointer rounded-full transition-colors"
          onClick={() => toggleDone(task)}
          tabIndex={-1}
        />

        <TaskEditPopover surface="sidebar" task={task}>
          <button
            // dnd-kit's drag instructions (set on DndContext).
            aria-describedby={attributes["aria-describedby"]}
            aria-keyshortcuts="Space X"
            // The margins take in the row, the heading over it and the
            // space under the list when an arrow key brings it into view.
            className="focus-visible:after:ring-ring/60 flex min-w-0 flex-1 cursor-grab scroll-mt-11 scroll-mb-6 flex-col gap-1 pr-2 text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2"
            onKeyDown={takeSpace}
            onKeyUp={takeSpace}
            ref={editorButtonRef}
            // One row takes Tab; `useListKeys` picks it.
            tabIndex={-1}
            type="button"
          >
            <span
              className={cn(
                "text-sm leading-snug",
                isDone ? "text-muted-foreground line-through" : ""
              )}
            >
              {task.title}
              {isDone ? <span className="sr-only">(done)</span> : null}
              {isSelected ? <span className="sr-only">(selected)</span> : null}
            </span>

            <span className="text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
              {subtasks?.parentTitle === undefined ? null : (
                <span className="flex max-w-full min-w-0 items-center gap-1">
                  <CornerDownRight className="size-3 shrink-0" />
                  <span className="sr-only">Subtask of</span>
                  <span className="truncate">
                    {subtasks.parentTitle || "(No title)"}
                  </span>
                </span>
              )}
              <span className="flex items-center gap-1">
                <Clock className="size-3" />
                {formatDuration(task.durationMinutes)}
              </span>

              {scheduledZdt ? (
                <span className="flex items-center gap-1">
                  <CalendarClock className="size-3" />
                  {formatScheduledAt(scheduledZdt, today)}
                </span>
              ) : null}

              {task.dueDate ? (
                <span
                  className={cn(
                    "flex items-center gap-1",
                    isPastDue ? "text-destructive" : ""
                  )}
                >
                  <CalendarDays className="size-3" />
                  Due{" "}
                  {formatPlainDate(task.dueDate, {
                    day: "numeric",
                    month: "short",
                  })}
                  {/* Tag and Inbox lists have no Overdue heading to say so. */}
                  {isPastDue ? (
                    <span className="sr-only">(overdue)</span>
                  ) : null}
                </span>
              ) : null}
              {checklist ? (
                <span className="flex items-center gap-1">
                  <ListChecks className="size-3" />
                  <span className="sr-only">Checklist</span>
                  {checklist.done}/{checklist.total}
                </span>
              ) : null}
              {subtasks?.total ? (
                <span className="flex items-center gap-1">
                  <ListTree className="size-3" />
                  <span className="sr-only">Subtasks</span>
                  {subtasks.done}/{subtasks.total}
                </span>
              ) : null}
              {task.tags
                .filter((tag) => tag.id !== hiddenTagId)
                .map((tag) => (
                  <span
                    className="bg-foreground/[0.06] flex max-w-full min-w-0 items-center gap-1 rounded-sm px-1.5 leading-5"
                    key={tag.id}
                  >
                    <TagGlyph className="size-3 shrink-0" tag={tag} />
                    <span className="truncate">{tag.name}</span>
                  </span>
                ))}
            </span>
          </button>
        </TaskEditPopover>
      </div>
    </TaskActionMenu>
  );
});
