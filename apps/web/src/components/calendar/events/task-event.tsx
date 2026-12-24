"use client";

import { useDraggable } from "@dnd-kit/core";
import { tagColors, taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import { mirroredBlock } from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import type { SubtaskFacts } from "@kompose/state/atoms/tasks";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist } from "@kompose/state/checklist";
import type { TaskSegment } from "@kompose/state/day-items";
import {
  useTaskBlocks,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import type { BlockState } from "@kompose/state/task-blocks";
import { blockState, blockStateLabel } from "@kompose/state/task-blocks";
import { formatDuration, formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarCheck,
  CircleCheck,
  CircleDashed,
  CornerDownRight,
  ListChecks,
  ListTree,
} from "lucide-react";
import { memo, useCallback, useRef } from "react";
import type { Temporal } from "temporal-polyfill";

import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { tagIconMap } from "../../tags/tag-icon-map";
import { TaskActionMenu } from "../../task-form/task-action-menu";
import { TaskEditPopover } from "../../task-form/task-edit-popover";
import { useBlockFeedback } from "../../task-form/use-block-feedback";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import { PIXELS_PER_HOUR } from "../constants";
import { ownPresses } from "../dnd/helpers";
import { taskItemKey, useIsItemMoving } from "../dnd/moving-item";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";

export function taskMarkSwatch(task: Task) {
  return taskTagSwatch(task.tags) ?? tagColors.sky.swatch;
}

/**
 * A timed task block's surface: tinted like an event when a tag gives it a color,
 * otherwise a plain card.
 */
function taskSurface(task: Task, state?: BlockState | null) {
  const swatch = taskTagSwatch(task.tags);
  return {
    className: cn(
      swatch
        ? "event-surface pl-2"
        : "border-foreground/20 bg-card text-card-foreground dark:border-foreground/12 border pl-1.5",
      state === "needsConfirming" &&
        "border-foreground/30! dark:border-foreground/40! border-dashed!",
      state === "worked" &&
        "[&_.block-meta]:text-muted-foreground bg-[var(--block-fill)] [--block-fill:var(--muted)] dark:[--block-fill:var(--accent)]"
    ),
    style: swatch ? eventColor(swatch) : undefined,
  };
}

/**
 * "Worked 2h" or "Needs confirming" on a block; a planned one, like a task
 * with no blocks, says nothing.
 */
export function blockDetail(
  block: TaskBlock | null,
  now: Temporal.ZonedDateTime
): BlockDetail[] {
  const state = block && blockState(block, now);
  if (!(block && state) || state === "planned") {
    return [];
  }
  return [
    {
      icon: state === "worked" ? CircleCheck : CircleDashed,
      label: blockStateLabel(block, state),
      needsLabel: true,
    },
  ];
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

function BlockStatus({
  beforeWrite,
  block,
  short,
  taskId,
}: {
  beforeWrite: () => void;
  block: TaskBlock;
  short: boolean;
  taskId: string;
}) {
  const { updateBlock } = useTaskBlocks(undefined, beforeWrite);
  if (block.done) {
    return (
      <span className="text-muted-foreground flex min-w-0 items-center gap-1">
        <CircleCheck
          aria-hidden
          className="size-3 shrink-0"
          data-worked-icon=""
        />
        {short ? null : (
          <span className="truncate @max-[5rem]:hidden">
            {blockStateLabel(block, "worked")}
          </span>
        )}
      </span>
    );
  }
  const label = `Confirm ${formatDuration(block.durationMinutes)}`;
  const button = (
    <Button
      aria-label={`${label} worked`}
      className={cn(
        "text-foreground border-foreground/20 dark:border-foreground/30 pointer-events-auto relative z-10 min-w-0 shrink text-[11px]",
        short ? "size-4 p-0" : "max-w-full px-1"
      )}
      onClick={() => {
        updateBlock.mutate({
          block: { done: true },
          blockId: block.id,
          taskId,
        });
      }}
      size="xs"
      type="button"
      variant="outline"
    >
      <CircleDashed aria-hidden className="size-3 shrink-0" />
      {short ? null : (
        <span className="truncate @max-[5rem]:hidden">{label}</span>
      )}
    </Button>
  );
  return short ? (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label} worked</TooltipContent>
    </Tooltip>
  ) : (
    button
  );
}

export const TaskEvent = memo(function TaskEventInner({
  block,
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
  // task's two parts need their own. Each block of a task moves by itself.
  const itemId = block?.id ?? task.id;
  const dragId = `event-${itemId}-${segmentStart.toPlainDate()}`;
  const isMoving = useIsItemMoving(taskItemKey(itemId));
  // A drag moves or resizes the block alone (see `DragData`).
  const dragged = {
    blockId: block?.id,
    task: block
      ? {
          ...task,
          durationMinutes: block.durationMinutes,
          startDate: block.startDate,
          startTime: block.startTime,
        }
      : task,
  };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    attributes: { roleDescription: "task" },
    data: {
      ...dragged,
      // Moving an overnight task's second-day part shifts the whole task.
      grabOffsetMinutes: segmentStart
        .since(taskStart)
        .total({ unit: "minutes" }),
      type: "task",
    },
    id: dragId,
  });

  const {
    attributes: startAttributes,
    listeners: startListeners,
    setNodeRef: setStartHandleRef,
  } = useDraggable({
    data: { ...dragged, direction: "start", type: "task-resize" },
    id: `${dragId}-resize-start`,
  });

  const {
    attributes: endAttributes,
    listeners: endListeners,
    setNodeRef: setEndHandleRef,
  } = useDraggable({
    data: { ...dragged, direction: "end", type: "task-resize" },
    id: `${dragId}-resize-end`,
  });

  const { updateTaskOrAsk } = useTaskMutations();
  const now = useAtomValue(nowZonedDateTimeAtom);
  const state = block && blockState(block, now);
  const feedback = useBlockFeedback(task.blocks);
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
  const visibleMinutes = Math.min(segmentDurationMinutes, uncoveredMinutes);
  const isShort = visibleMinutes < 30;
  const status =
    block && state !== "planned" ? (
      <BlockStatus
        beforeWrite={feedback.beforeWrite}
        block={block}
        short={visibleMinutes < 45}
        taskId={task.id}
      />
    ) : null;
  const surface = taskSurface(task, state);

  return (
    // The editor trigger covers the block, with Done or Confirm above it.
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
            isShort ? "items-center py-0" : "items-start py-1",
            block && !isShort && visibleMinutes < 60 && "py-0.5"
          )}
          style={surface.style}
        >
          {/* Narrow blocks give the checkbox's room to the title; the editor
            has Done too. */}
          {block ? null : (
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
          )}
          <div className="grid h-full min-w-0 flex-1 grid-rows-[minmax(0,1fr)]">
            <TaskEditPopover
              align="start"
              side="right"
              // Search opens one editor: the block the task's row shows.
              surface={
                block && block.id !== mirroredBlock(task.blocks)?.id
                  ? null
                  : "calendar"
              }
              task={task}
            >
              <button
                aria-describedby={attributes["aria-describedby"]}
                aria-label={`${task.title} ${formatTimeRange(taskStart, taskEnd)}`}
                className="focus-visible:after:ring-ring/60 col-start-1 row-start-1 cursor-grab after:absolute after:inset-0 after:rounded-[5px] focus-visible:outline-none focus-visible:after:ring-2"
                ref={editorButtonRef}
                type="button"
              />
            </TaskEditPopover>
            <div
              className="pointer-events-none col-start-1 row-start-1 flex min-w-0 flex-col"
              {...feedback.events}
            >
              <BlockContent
                description={checklist.notes}
                details={taskDetails(task, checklist.items, subtasks)}
                end={segmentEnd}
                shownEnd={taskEnd}
                shownStart={taskStart}
                start={segmentStart}
                status={status}
                struck={isDone}
                title={task.title}
                uncoveredMinutes={uncoveredMinutes}
              />
            </div>
          </div>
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
