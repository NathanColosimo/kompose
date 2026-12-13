"use client";

import { useDraggable } from "@dnd-kit/core";
import { tagColors, taskTagSwatch } from "@kompose/api/routers/tag/colors";
import { mirroredBlock } from "@kompose/api/routers/task/blocks";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist } from "@kompose/state/checklist";
import type { TaskSegment } from "@kompose/state/day-items";
import { useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import type { BlockState } from "@kompose/state/task-blocks";
import { blockState, workedLabel } from "@kompose/state/task-blocks";
import { formatDuration } from "@kompose/state/temporal-utils";
import { atom, useAtomValue } from "jotai";
import {
  CalendarCheck,
  Check,
  CircleCheck,
  CircleDashed,
  ListChecks,
} from "lucide-react";
import { memo, useMemo, useRef } from "react";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { tagIconMap } from "../../tags/tag-icon-map";
import { TaskActionMenu } from "../../task-form/task-action-menu";
import { TaskEditPopover } from "../../task-form/task-edit-popover";
import { useToggleTaskDone } from "../../task-form/worked-question";
import { Checkbox } from "../../ui/checkbox";
import { PIXELS_PER_HOUR } from "../constants";
import { ownPresses } from "../dnd/helpers";
import { taskItemKey, useIsItemMoving } from "../dnd/moving-item";
import type { DragData } from "../dnd/types";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";

export function taskMarkSwatch(task: TaskSelectDecoded) {
  return taskTagSwatch(task.tags) ?? tagColors.sky.swatch;
}

/**
 * A timed task block's surface: tinted like an event when a tag gives it a color,
 * otherwise a plain card.
 */
function taskSurface(task: TaskSelectDecoded) {
  const swatch = taskTagSwatch(task.tags);
  if (!swatch) {
    return {
      className:
        "border border-foreground/20 bg-card pl-1.5 text-card-foreground dark:border-foreground/12",
    };
  }
  return { className: "event-surface pl-2", style: eventColor(swatch) };
}

/** What a split task's block says first: its worked time, or that it needs it. */
function blockDetail(
  block: TaskBlockDecoded,
  state: BlockState
): BlockDetail | null {
  if (block.workedMinutes !== null) {
    return {
      icon: CircleCheck,
      label: workedLabel(block.workedMinutes),
      needsLabel: true,
    };
  }
  return state === "needsConfirming"
    ? { icon: CircleDashed, label: "Needs confirming", needsLabel: true }
    : null;
}

/**
 * The block's worked state (for a split task's block), the task's first
 * tag, plus a count of the rest, its due date and checklist.
 */
export function taskDetails(
  task: TaskSelectDecoded,
  checklist: ChecklistItem[],
  block?: { block: TaskBlockDecoded; state: BlockState }
): BlockDetail[] {
  const details: BlockDetail[] = [];
  const worked = block && blockDetail(block.block, block.state);
  if (worked) {
    details.push(worked);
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
  return details;
}

/**
 * A block's state, re-rendering only when it changes: an unconfirmed block
 * turns "needs confirming" as it ends.
 */
export function useBlockState(
  block: TaskBlockDecoded | null,
  timeZone: string
): BlockState | null {
  const stateAtom = useMemo(
    () =>
      atom((get) =>
        block
          ? blockState(block, { now: get(nowZonedDateTimeAtom), timeZone })
          : null
      ),
    [block, timeZone]
  );
  return useAtomValue(stateAtom);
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
  const state = useBlockState(block, segmentStart.timeZoneId);
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // task's two parts need their own. A split task's blocks move on their own.
  const itemId = block?.id ?? task.id;
  const dragId = `event-${itemId}-${segmentStart.toPlainDate()}`;
  const isMoving = useIsItemMoving(taskItemKey(itemId));
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    attributes: { roleDescription: "task" },
    data: {
      block,
      // Moving an overnight task's second-day part shifts the whole task.
      grabOffsetMinutes: segmentStart
        .since(taskStart)
        .total({ unit: "minutes" }),
      task,
      type: "task",
    } satisfies DragData,
    id: dragId,
  });

  const {
    attributes: startAttributes,
    listeners: startListeners,
    setNodeRef: setStartHandleRef,
  } = useDraggable({
    data: {
      block,
      direction: "start",
      task,
      type: "task-resize",
    } satisfies DragData,
    id: `${dragId}-resize-start`,
  });

  const {
    attributes: endAttributes,
    listeners: endListeners,
    setNodeRef: setEndHandleRef,
  } = useDraggable({
    data: {
      block,
      direction: "end",
      task,
      type: "task-resize",
    } satisfies DragData,
    id: `${dragId}-resize-end`,
  });

  const toggleDone = useToggleTaskDone();
  const { updateBlock } = useTaskBlocks();
  const editorButtonRef = useRef<HTMLButtonElement>(null);

  const segmentDurationMinutes = Math.round(
    segmentEnd.since(segmentStart).total({ unit: "minutes" })
  );
  const isDone = task.status === "done";
  const checklist = readChecklist(task.description ?? "");
  // Under 30 minutes visible, the block is one centered line.
  const isShort = Math.min(segmentDurationMinutes, uncoveredMinutes) < 30;
  const surface = taskSurface(task);
  const needsConfirming = block !== null && state === "needsConfirming";
  // Search opens the task where the calendar scrolls to: the start of the
  // block it mirrors.
  const opensFromSearch =
    isFirstSegment &&
    (block === null || block.id === mirroredBlock(task.blocks)?.id);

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
            // Ended and not yet confirmed: drawn as a draft of the work.
            needsConfirming && "border-dashed opacity-75",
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
              onClick={(event) => {
                event.stopPropagation();
                toggleDone(task);
              }}
            />
          </span>
          <TaskEditPopover
            align="start"
            side="right"
            surface={opensFromSearch ? "calendar" : null}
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
                details={taskDetails(
                  task,
                  checklist.items,
                  block && state ? { block, state } : undefined
                )}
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
          {needsConfirming ? (
            <button
              aria-label={`Count ${formatDuration(block.durationMinutes)} as worked`}
              className="bg-background/80 text-foreground hover:bg-background focus-visible:ring-ring/60 border-foreground/25 relative z-10 flex h-5 shrink-0 cursor-pointer items-center gap-1 self-start rounded-sm border px-1 text-[11px] font-medium transition-[background-color,transform] focus-visible:ring-2 focus-visible:outline-none active:scale-[0.97] @max-[7rem]:px-0.5"
              onClick={() =>
                updateBlock.mutate({
                  block: { workedMinutes: block.durationMinutes },
                  blockId: block.id,
                })
              }
              type="button"
            >
              <Check aria-hidden className="size-3" />
              <span className="@max-[7rem]:hidden">Worked</span>
            </button>
          ) : null}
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

/** The dragged task or block, under the pointer. */
export function TaskEventPreview({
  block,
  task,
}: {
  block: TaskBlockDecoded | null;
  task: TaskSelectDecoded;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const surface = taskSurface(task);
  const { durationMinutes, startDate, startTime } = block ?? task;
  const isShortTask = durationMinutes <= 15;
  const shortTaskHeight = (15 / 60) * PIXELS_PER_HOUR;

  const startZdt =
    startDate && startTime
      ? startDate.toZonedDateTime({ plainTime: startTime, timeZone })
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
            end={startZdt.add({ minutes: durationMinutes })}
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
