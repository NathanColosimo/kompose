import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import type { TaskDates } from "@kompose/api/routers/task/subtasks";
import {
  clampSubtaskDate,
  subtaskBounds,
} from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { formatDuration, formatEventWhen } from "./temporal-utils";

/** A task's scheduled blocks, as the apps show them. See documents/task-blocks.md. */

export type BlockState = "needsConfirming" | "planned" | "worked";

export function blockState(
  block: TaskBlock,
  now: Temporal.ZonedDateTime
): BlockState {
  if (block.done) {
    return "worked";
  }
  const end = block.startDate
    .toZonedDateTime({ plainTime: block.startTime, timeZone: now.timeZoneId })
    .add({ minutes: block.durationMinutes });
  return Temporal.ZonedDateTime.compare(end, now) <= 0
    ? "needsConfirming"
    : "planned";
}

export function blockStateLabel(block: TaskBlock, state: BlockState): string {
  switch (state) {
    case "worked":
      return `Worked ${formatDuration(block.durationMinutes)}`;
    case "needsConfirming":
      return "Needs confirming";
    case "planned":
      return "Planned";
    default:
      return state satisfies never;
  }
}

/** "Mon, Dec 14 · 9 – 11 AM". */
export function slotWhen(slot: BlockSlot, timeZone: string): string {
  const start = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  return formatEventWhen(start, start.add({ minutes: slot.durationMinutes }));
}

export function blockMinutes({ blocks }: Pick<Task, "blocks">) {
  let worked = 0;
  let total = 0;
  for (const block of blocks) {
    total += block.durationMinutes;
    if (block.done) {
      worked += block.durationMinutes;
    }
  }
  return { total, worked };
}

export function blockTotalLabel({
  total,
  worked,
}: ReturnType<typeof blockMinutes>) {
  if (!worked) {
    return formatDuration(total);
  }
  return worked === total
    ? `${formatDuration(worked)} worked`
    : `${formatDuration(worked)} of ${formatDuration(total)} worked`;
}

/**
 * The block "Add time" starts from: the task's length, at its time on the
 * day after it, or after today if that's later.
 */
export function addedBlock(
  { durationMinutes, startDate, startTime }: BlockSlot,
  today: Temporal.PlainDate,
  parent?: TaskDates
): BlockSlot {
  const after =
    Temporal.PlainDate.compare(startDate, today) > 0 ? startDate : today;
  const next = after.add({ days: 1 });
  return {
    durationMinutes,
    startDate: parent ? clampSubtaskDate(next, subtaskBounds(parent)) : next,
    startTime,
  };
}

/**
 * The task's slot cut into `count` blocks of equal length (the first takes
 * any leftover minutes), at its time on consecutive days. The user then
 * moves them where they belong.
 */
export function equalSplit(task: BlockSlot, count: number): BlockSlot[] {
  const each = Math.floor(task.durationMinutes / count);
  return Array.from({ length: count }, (_, index) => ({
    durationMinutes:
      index === 0 ? task.durationMinutes - each * (count - 1) : each,
    startDate: task.startDate.add({ days: index }),
    startTime: task.startTime,
  }));
}
