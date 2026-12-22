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
import {
  PICKED_UP,
  taskItemKey,
  useIsItemHeld,
  useIsItemMoving,
} from "../dnd/moving-item";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";
import { ResizeGrip } from "./resize-grip";

export function taskMarkSwatch(task: Task) {
  return taskTagSwatch(task.tags) ?? tagColors.sky.swatch;
}

/**
 * A task's surface in the hours and the all-day row: tinted like an event
 * when a tag gives it a color, otherwise a plain card.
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
  const resized = {
    end: taskEnd,
    start: taskStart,
    task,
    type: "task-resize",
  } as const;
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // task's two parts need their own.
  const dragId = `event-${task.id}-${segmentStart.toPlainDate()}`;
  const isMoving = useIsItemMoving(taskItemKey(task.id));
  const isHeld = useIsItemHeld(taskItemKey(task.id));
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

  const { updateTaskOrAsk } = useTaskMutations();
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const openEditor = () => editorButtonRef.current?.click();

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
          "group pointer-events-auto relative h-full cursor-grab rounded-md pt-px select-none",
          isDragging ? PICKED_UP : "",
          isDone ? "opacity-60" : "",
          isMoving ? "opacity-0" : ""
        )}
        data-held={isHeld || undefined}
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
        {segmentStart.equals(taskStart) ? (
          <ResizeGrip
            blockId={dragId}
            data={{ ...resized, direction: "start" }}
            onClick={openEditor}
          />
        ) : null}
        {segmentEnd.equals(taskEnd) ? (
          <ResizeGrip
            blockId={dragId}
            data={{ ...resized, direction: "end" }}
            onClick={openEditor}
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
          "@container flex h-full gap-1.5 overflow-clip rounded-[5px] pr-1.5",
          surface.className,
          isShort ? "items-center py-0" : "items-start py-1"
        )}
        style={surface.style}
      >
        <Checkbox
          checked={isDone}
          className={cn(
            // Hidden sooner than at rest (5.5rem), so the time always fits.
            "border-foreground/60 size-3.5 @max-[8rem]:hidden",
            isShort ? "" : "mt-px"
          )}
          tabIndex={-1}
        />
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
