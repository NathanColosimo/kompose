import { MAX_BLOCK_MINUTES } from "@kompose/api/routers/task/blocks";
import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import type { TaskDates } from "@kompose/api/routers/task/subtasks";
import { clampSubtaskDate } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { formatDuration } from "./temporal-utils";

/** A task's scheduled blocks, as the apps show them. See documents/task-blocks.md. */

/** Unmarked: the block has ended and the user hasn't said it was worked. */
export type BlockState = "planned" | "unmarked" | "worked";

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
  return Temporal.ZonedDateTime.compare(end, now) <= 0 ? "unmarked" : "planned";
}

export function blockStateLabel(block: TaskBlock, state: BlockState): string {
  switch (state) {
    case "worked":
      return `Worked ${formatDuration(block.durationMinutes)}`;
    case "unmarked":
      return `Worked ${formatDuration(block.durationMinutes)}?`;
    case "planned":
      return "Planned";
    default:
      return state satisfies never;
  }
}

/**
 * "Worked 2h" or "Worked 2h?" for a block's list of details; a planned
 * one, like a task with no blocks, says nothing.
 */
export function blockDetail<Icon>(
  block: TaskBlock | null,
  now: Temporal.ZonedDateTime,
  icons: Record<Exclude<BlockState, "planned">, Icon>
) {
  if (!block) {
    return { details: [], unmarked: false };
  }
  const state = blockState(block, now);
  if (state === "planned") {
    return { details: [], unmarked: false };
  }
  const detail = {
    icon: icons[state],
    label: blockStateLabel(block, state),
    needsLabel: true,
  };
  return { details: [detail], unmarked: state === "unmarked" };
}

/** A task's length and how much of it is worked: without blocks, its own
 * length and nothing. With them, `durationMinutes` is only one block's. */
export function blockMinutes({
  blocks,
  durationMinutes,
}: Pick<Task, "blocks" | "durationMinutes">) {
  let worked = 0;
  let total = blocks.length ? 0 : durationMinutes;
  for (const block of blocks) {
    total += block.durationMinutes;
    if (block.done) {
      worked += block.durationMinutes;
    }
  }
  return { total, worked };
}

export function blockTotalLabel(
  task: Pick<Task, "blocks" | "durationMinutes">
) {
  const { total, worked } = blockMinutes(task);
  if (!worked) {
    return formatDuration(total);
  }
  return worked === total
    ? `${formatDuration(worked)} worked`
    : `${formatDuration(worked)} of ${formatDuration(total)} worked`;
}

/**
 * The block "Add time" starts from: the task's length, at its time on the
 * day after it, or after today if that's later. With 0 `days`, on that day.
 */
export function suggestedBlock(
  { durationMinutes, startDate, startTime }: BlockSlot,
  today: Temporal.PlainDate,
  parent?: TaskDates,
  days = 1
): BlockSlot {
  const after =
    Temporal.PlainDate.compare(startDate, today) > 0 ? startDate : today;
  const next = after.add({ days });
  return {
    durationMinutes,
    startDate: parent ? clampSubtaskDate(next, parent) : next,
    startTime,
  };
}

function splitMinutes({ durationMinutes }: BlockSlot, count: number) {
  const each = Math.floor(durationMinutes / count);
  return { each, first: durationMinutes - each * (count - 1) };
}

export function splitCounts(task: BlockSlot, parent?: TaskDates) {
  return [2, 3, 4].filter((count) => {
    const { each, first } = splitMinutes(task, count);
    if (each < 15 || first > MAX_BLOCK_MINUTES) {
      return false;
    }
    if (!parent) {
      return true;
    }
    // The saved start already fits, and the blocks fall on consecutive days.
    const last = task.startDate.add({ days: count - 1 });
    return last.equals(clampSubtaskDate(last, parent));
  });
}

/**
 * The task's slot cut into `count` blocks of equal length (the first takes
 * any leftover minutes), at its time on consecutive days. The user then
 * moves them where they belong.
 */
export function equalSplit(task: BlockSlot, count: number) {
  const { each, first } = splitMinutes(task, count);
  return Array.from({ length: count }, (_, index) => ({
    durationMinutes: index === 0 ? first : each,
    // Named here, so a second edit can target a block still being saved.
    id: uuidv7(),
    startDate: task.startDate.add({ days: index }),
    startTime: task.startTime,
  }));
}
