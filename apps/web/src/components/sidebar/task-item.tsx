"use client";

import { useDraggable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { checklistProgress } from "@kompose/state/checklist";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import {
  formatDuration,
  formatPlannedDay,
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
import type { MouseEvent } from "react";
import { memo, useLayoutEffect, useRef } from "react";
import { Temporal } from "temporal-polyfill";
import { ownPresses } from "@/components/calendar/dnd/helpers";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { TagGlyph } from "../tags/tag-glyph";
import { TaskActionMenu } from "../task-form/task-action-menu";
import { TaskEditPopover } from "../task-form/task-edit-popover";
import { Checkbox } from "../ui/checkbox";

interface TaskItemProps {
  /** A tag not to show, because the list is already that tag's. */
  hiddenTagId?: string;
  /** Whether the list already says the day it's planned for. */
  isDayListed?: boolean;
  /** Whether the list has it under Overdue, for its due date or its plan. */
  isOverdue?: boolean;
  task: Task;
}

/** When it's planned for: its day and time, or its day if that's news here. */
function plannedText({
  hiddenTagId,
  isDayListed,
  task: { dueDate, startDate, startTime, status, tags },
  timeZone,
  today,
}: TaskItemProps & { timeZone: string; today: Temporal.PlainDate }) {
  if (!startDate) {
    return null;
  }
  if (startTime) {
    return formatScheduledAt(
      startDate.toZonedDateTime({ plainTime: startTime, timeZone }),
      today
    );
  }
  // A day alone on a finished task would read as the day it was finished.
  if (isDayListed || status === "done") {
    return null;
  }
  // The line has no room for two dates and a tag.
  const hasTag = tags.some((tag) => tag.id !== hiddenTagId);
  return dueDate && (hasTag || dueDate.equals(startDate))
    ? null
    : formatPlannedDay(startDate, today);
}

export const TaskItem = memo(function TaskItemInner({
  hiddenTagId,
  isDayListed = false,
  isOverdue = false,
  task,
}: TaskItemProps) {
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    data: {
      task,
      type: "task",
    },
    id: `task-${task.id}`,
  });

  const { updateTaskOrAsk } = useTaskMutations();
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const keyboardToggle = useRef<HTMLButtonElement | null>(null);

  // Changing sections remounts the row. Check focus before removal and
  // focus the replacement once React has committed the new section.
  useLayoutEffect(
    () => () => {
      const checkbox = keyboardToggle.current;
      if (checkbox?.matches(":focus-visible")) {
        queueMicrotask(() => {
          document.querySelector<HTMLButtonElement>(`#${checkbox.id}`)?.focus();
        });
      }
    },
    []
  );

  function handleStatusToggle(event: MouseEvent<HTMLButtonElement>) {
    keyboardToggle.current = event.detail === 0 ? event.currentTarget : null;
    const newStatus = task.status === "done" ? "todo" : "done";
    updateTaskOrAsk({
      id: task.id,
      scope: "this",
      task: { status: newStatus },
    });
  }

  const planned = plannedText({
    hiddenTagId,
    isDayListed,
    task,
    timeZone,
    today,
  });

  const isDone = task.status === "done";
  const checklist = checklistProgress(task.description);
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const isPastDue =
    !isDone &&
    task.dueDate !== null &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;
  // A plan for today is late only if the due date isn't what makes it overdue.
  const isPlanPast =
    isOverdue &&
    task.startDate !== null &&
    (!isPastDue || Temporal.PlainDate.compare(task.startDate, today) < 0);

  // The row drags (pointer only); its checkbox and the button that opens
  // the editor sit side by side, so neither control holds the other. The
  // button's ::after stretches over the row, so a click anywhere opens it,
  // and the button reaches the row's right edge, where the editor opens.
  return (
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      surface="sidebar"
      task={task}
    >
      <div
        className={cn(
          "group relative flex cursor-grab items-start gap-2.5 rounded-md py-2 pl-2 transition-colors",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          // Hide original when dragging - DragOverlay shows the preview
          isDragging ? "opacity-0" : ""
        )}
        ref={setNodeRef}
        {...ownPresses(listeners)}
      >
        <Checkbox
          aria-label={`Done: ${task.title}`}
          checked={isDone}
          className="border-muted-foreground group-hover:border-foreground z-10 mt-0.5 size-4 shrink-0 cursor-pointer rounded-full transition-colors"
          id={`sidebar-task-${task.id}`}
          onClick={handleStatusToggle}
        />

        <TaskEditPopover surface="sidebar" task={task}>
          <button
            // dnd-kit's drag instructions (set on DndContext).
            aria-describedby={attributes["aria-describedby"]}
            className="focus-visible:after:ring-ring/60 flex min-w-0 flex-1 cursor-grab flex-col gap-1 pr-2 text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2"
            ref={editorButtonRef}
            type="button"
          >
            <span
              className={cn(
                "text-sm leading-snug",
                isDone ? "text-muted-foreground line-through" : ""
              )}
            >
              {task.title}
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

              {planned ? (
                <span
                  className={cn(
                    "flex items-center gap-1",
                    isPlanPast ? "text-destructive" : ""
                  )}
                >
                  <CalendarClock className="size-3" />
                  {planned}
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
