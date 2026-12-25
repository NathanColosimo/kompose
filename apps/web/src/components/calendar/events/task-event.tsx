"use client";

import { useDraggable } from "@dnd-kit/core";
import { tagColors, taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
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
import { tagIconMap } from "../../tags/tag-icon-map";
import { TaskActionMenu } from "../../task-form/task-action-menu";
import { TaskEditPopover } from "../../task-form/task-edit-popover";
import { Checkbox } from "../../ui/checkbox";
import { ownPresses } from "../dnd/helpers";
import { taskItemKey, useIsItemMoving } from "../dnd/moving-item";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor, REPEATS } from "./block-content";

export function taskMarkSwatch(task: Task) {
  return taskTagSwatch(task.tags) ?? tagColors.sky.swatch;
}

/**
 * A timed task block's surface: tinted like an event when a tag gives it a color,
 * otherwise a plain card.
 */
function taskSurface(task: Task) {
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
 * Whether it repeats, a subtask's parent, the task's first tag plus a count of
 * the rest, its due date, checklist and subtasks.
 */
export function taskDetails(
  task: Task,
  checklist: ChecklistItem[],
  subtasks: SubtaskFacts | undefined
): BlockDetail[] {
  const details: BlockDetail[] = task.seriesMasterId ? [REPEATS] : [];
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

/**
 * The checkbox's place, beside the title. In a narrow block it lies over the
 * title's first line, which starts after it (`/task` in BlockContent). There
 * Safari on an iPhone can paint the title's background over it, unless it has a
 * layer of its own. With no room for a word beside it, the title has its place;
 * the editor and the block's menu still mark the task done. Large text doesn't
 * make it higher than a block of 15 minutes, which stays 18px.
 */
const CHECKBOX =
  "relative z-10 flex shrink-0 [@container_task_(height<24px)]:[--spacing:min(0.25rem,4px)] @max-[2.75rem]/task:hidden @max-[5.5rem]/task:-mr-[1.25rem] @max-[5.5rem]/task:supports-[-webkit-touch-callout:none]:will-change-transform";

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
  const { attributes, listeners, setNodeRef } = useDraggable({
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
      end: taskEnd,
      start: taskStart,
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
      end: taskEnd,
      start: taskStart,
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
          isDone ? "opacity-60" : "",
          isMoving ? "opacity-0" : ""
        )}
        ref={setNodeRef}
        title={task.title}
        {...ownPresses(listeners)}
      >
        <div
          className={cn(
            "relative flex h-full gap-1.5 overflow-clip rounded-[5px] pr-0.5 [container:task/size]",
            surface.className,
            isShort ? "items-center py-0" : "items-start py-1"
          )}
          style={surface.style}
        >
          <span
            className={cn(
              CHECKBOX,
              isShort ? "" : "mt-px",
              // Beside its title, not under what covers the rest of the block.
              isShort && uncoveredMinutes < segmentDurationMinutes
                ? "mt-[calc((18px-var(--spacing)*3.5)/2)] self-start [--spacing:min(0.25rem,4px)]"
                : ""
            )}
          >
            <Checkbox
              aria-label={`Done: ${task.title}`}
              checked={isDone}
              // Easy to hit: 44px high for a finger, unless the title goes on
              // under it. Not over a narrow block's edge, which resizes it.
              className={cn(
                "border-foreground/60 size-3.5 cursor-pointer pointer-fine:@max-[5.5rem]/task:after:inset-x-0",
                isShort
                  ? ""
                  : "pointer-coarse:@min-[5.5rem]/task:after:inset-[-8px_-8px_-25px_-12px]"
              )}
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

/** The dragged task (DragPreview), looking as its block does at rest. */
export function TaskEventPreview({
  end,
  segmentEnd,
  segmentStart,
  start,
  task,
}: TaskSegment) {
  const isDone = task.status === "done";
  const checklist = readChecklist(task.description ?? "");
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const isShort =
    segmentEnd.since(segmentStart).total({ unit: "minutes" }) < 30;
  const surface = taskSurface(task);
  return (
    // Solid even when done, as other blocks can be under it.
    <div className="h-full pt-px">
      <div
        className={cn(
          "flex h-full gap-1.5 overflow-clip rounded-[5px] pr-0.5 [container:task/size]",
          surface.className,
          isShort ? "items-center py-0" : "items-start py-1"
        )}
        style={surface.style}
      >
        <span className={cn(CHECKBOX, isShort ? "" : "mt-px")}>
          <Checkbox
            checked={isDone}
            className="border-foreground/60 size-3.5"
            tabIndex={-1}
          />
        </span>
        <div className="h-full min-w-0 flex-1">
          <BlockContent
            description={checklist.notes}
            details={taskDetails(task, checklist.items, subtasks)}
            end={segmentEnd}
            shownEnd={end}
            shownStart={start}
            start={segmentStart}
            struck={isDone}
            title={task.title}
          />
        </div>
      </div>
    </div>
  );
}
