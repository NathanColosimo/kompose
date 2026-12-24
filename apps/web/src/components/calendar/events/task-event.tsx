"use client";

import { useDraggable } from "@dnd-kit/core";
import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { SubtaskFacts } from "@kompose/state/atoms/tasks";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist } from "@kompose/state/checklist";
import type { TaskSegment } from "@kompose/state/day-items";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import {
  CalendarCheck,
  CornerDownRight,
  ListChecks,
  ListTree,
} from "lucide-react";
import { memo, useCallback, useRef } from "react";

import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { tagInk } from "../../tags/tag-glyph";
import { tagIconMap } from "../../tags/tag-icon-map";
import { TaskActionMenu } from "../../task-form/task-action-menu";
import { TaskEditPopover } from "../../task-form/task-edit-popover";
import { Checkbox } from "../../ui/checkbox";
import { PIXELS_PER_HOUR } from "../constants";
import { ownPresses } from "../dnd/helpers";
import { taskItemKey, useIsItemMoving } from "../dnd/moving-item";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";

/** The color of a task's mark in the month and in lists. */
export function taskInk(task: Task) {
  const swatch = taskTagSwatch(task.tags);
  return swatch ? tagInk(swatch) : "var(--muted-foreground)";
}

/**
 * A task's surface on the calendar: tinted like an event when a tag gives it a color,
 * otherwise a plain card.
 */
export function taskSurface(task: Task) {
  const swatch = taskTagSwatch(task.tags);
  if (!swatch) {
    return {
      className:
        "border border-foreground/20 bg-card pl-1.5 text-card-foreground dark:border-foreground/12",
    };
  }
  return { className: "event-surface pl-2", style: eventColor(swatch) };
}

/**
 * A subtask's parent, the task's first tag plus a count of the rest, its due
 * date, checklist and subtasks.
 */
export function taskDetails(
  task: Task,
  checklist: ChecklistItem[],
  subtasks: SubtaskFacts | undefined
): BlockDetail[] {
  const details: BlockDetail[] = [];
  if (subtasks?.parentTitle !== undefined) {
    details.push({
      icon: CornerDownRight,
      label: subtasks.parentTitle || "(No title)",
    });
  }
  const [first, ...rest] = task.tags;
  if (first) {
    details.push({
      icon: tagIconMap[first.icon],
      label: rest.length > 0 ? `${first.name} +${rest.length}` : first.name,
    });
  }
  if (task.dueDate) {
    details.push({
      icon: CalendarCheck,
      label: `Due ${formatPlainDate(task.dueDate, { day: "numeric", month: "short" })}`,
      needsLabel: true,
    });
  }
  if (checklist.length > 0) {
    const done = checklist.filter((item) => item.done).length;
    details.push({
      icon: ListChecks,
      label: `${done}/${checklist.length}`,
      needsLabel: true,
    });
  }
  if (subtasks?.total) {
    details.push({
      icon: ListTree,
      label: `${subtasks.done}/${subtasks.total}`,
      needsLabel: true,
    });
  }
  return details;
}

export const TaskEvent = memo(function TaskEventInner({
  task,
  segmentStart,
  segmentEnd,
  start: taskStart,
  end: taskEnd,
  uncoveredMinutes,
}: TaskSegment & { uncoveredMinutes: number }) {
  const isFirstSegment = segmentStart.equals(taskStart);
  const isLastSegment = segmentEnd.equals(taskEnd);
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // task's two parts need their own.
  const dragId = `event-${task.id}-${segmentStart.toPlainDate()}`;
  const isMoving = useIsItemMoving(taskItemKey(task.id));
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    attributes: { roleDescription: "task" },
    data: {
      // Moving an overnight task's second-day part shifts the whole task.
      grabOffsetMinutes: segmentStart
        .since(taskStart)
        .total({ unit: "minutes" }),
      task,
      type: "task",
    },
    id: dragId,
  });

  const {
    attributes: startAttributes,
    listeners: startListeners,
    setNodeRef: setStartHandleRef,
  } = useDraggable({
    data: {
      direction: "start",
      task,
      type: "task-resize",
    },
    id: `${dragId}-resize-start`,
  });

  const {
    attributes: endAttributes,
    listeners: endListeners,
    setNodeRef: setEndHandleRef,
  } = useDraggable({
    data: {
      direction: "end",
      task,
      type: "task-resize",
    },
    id: `${dragId}-resize-end`,
  });

  const { updateTaskOrAsk } = useTaskMutations();
  const editorButtonRef = useRef<HTMLButtonElement>(null);

  const handleStatusToggle = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const newStatus = task.status === "done" ? "todo" : "done";
      updateTaskOrAsk({
        id: task.id,
        scope: "this",
        task: { status: newStatus },
      });
    },
    [task.id, task.status, updateTaskOrAsk]
  );

  const segmentDurationMinutes = Math.round(
    segmentEnd.since(segmentStart).total({ unit: "minutes" })
  );
  const isDone = task.status === "done";
  const checklist = readChecklist(task.description ?? "");
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  // Under 30 minutes visible, the block is one centered line.
  const isShort = Math.min(segmentDurationMinutes, uncoveredMinutes) < 30;
  const surface = taskSurface(task);

  return (
    // The block drags (pointer only); its checkbox and the button that
    // opens the editor sit side by side, so neither control holds the
    // other. The button's ::after stretches over the block, so a click
    // anywhere opens it, and it reaches the block's right edge, where the
    // editor opens.
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      surface="calendar"
      task={task}
    >
      <div
        className={cn(
          "group pointer-events-auto relative h-full cursor-grab rounded-md pt-px",
          isDragging || isMoving ? "opacity-0" : "",
          isDone ? "opacity-60" : ""
        )}
        ref={setNodeRef}
        title={task.title}
        {...ownPresses(listeners)}
      >
        <div
          className={cn(
            "@container relative flex h-full gap-1.5 overflow-clip rounded-[5px] pr-1.5",
            surface.className,
            isShort ? "items-center py-0" : "items-start py-1"
          )}
          style={surface.style}
        >
          {/* Narrow blocks give the checkbox's room to the title; the editor
            has Done too. */}
          <span
            className={cn(
              "relative z-10 flex shrink-0 @max-[5.5rem]:hidden",
              isShort ? null : "mt-px"
            )}
          >
            <Checkbox
              aria-label={`Done: ${task.title}`}
              checked={isDone}
              className="border-foreground/60 size-3.5 cursor-pointer"
              onClick={handleStatusToggle}
            />
          </span>
          <TaskEditPopover
            align="start"
            side="right"
            surface="calendar"
            task={task}
          >
            <button
              // A column, so its text starts at the top as in any block (a
              // button centers its content); a short block centers its own.
              // dnd-kit's drag instructions (set on DndContext).
              aria-describedby={attributes["aria-describedby"]}
              className="focus-visible:after:ring-ring/60 flex h-full min-w-0 flex-1 cursor-grab flex-col text-left after:absolute after:inset-0 after:rounded-[5px] focus-visible:outline-none focus-visible:after:ring-2"
              ref={editorButtonRef}
              type="button"
            >
              <BlockContent
                description={checklist.notes}
                details={taskDetails(task, checklist.items, subtasks)}
                end={segmentEnd}
                shownEnd={taskEnd}
                shownStart={taskStart}
                start={segmentStart}
                struck={isDone}
                title={task.title}
                uncoveredMinutes={uncoveredMinutes}
              />
            </button>
          </TaskEditPopover>
        </div>
        {isFirstSegment ? (
          <div
            className="after:bg-foreground/45 absolute inset-x-0 -top-1 flex h-3 cursor-n-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
            ref={setStartHandleRef}
            {...startAttributes}
            {...ownPresses(startListeners)}
            {...GRIP_PROPS}
          />
        ) : null}
        {isLastSegment ? (
          <div
            className="after:bg-foreground/45 absolute inset-x-0 -bottom-1 flex h-3 cursor-s-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
            ref={setEndHandleRef}
            {...endAttributes}
            {...ownPresses(endListeners)}
            {...GRIP_PROPS}
          />
        ) : null}
      </div>
    </TaskActionMenu>
  );
});

export function TaskEventPreview({ task }: { task: Task }) {
  const timeZone = useAtomValue(timezoneAtom);
  const surface = taskSurface(task);
  const isShortTask = task.durationMinutes <= 15;
  const shortTaskHeight = (15 / 60) * PIXELS_PER_HOUR;

  const startZdt =
    task.startDate && task.startTime
      ? task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone })
      : null;

  return (
    <div
      className="w-48 cursor-grabbing rounded-md shadow-lg"
      style={isShortTask ? { height: shortTaskHeight } : undefined}
    >
      <div
        className={cn(
          "rounded-[5px] pr-1.5",
          surface.className,
          isShortTask ? "h-full py-0" : "py-1"
        )}
        style={surface.style}
      >
        {startZdt ? (
          <BlockContent
            end={startZdt.add({ minutes: task.durationMinutes })}
            start={startZdt}
            title={task.title}
          />
        ) : (
          <div className="truncate text-xs font-medium">{task.title}</div>
        )}
      </div>
    </div>
  );
}
