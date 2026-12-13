import { Temporal } from "temporal-polyfill";
import type { TaskBlockDecoded } from "./contract";

/**
 * Rules for a task split into scheduled blocks, shared by the server and the
 * apps. See documents/task-blocks.md.
 */

type BlockTiming = Pick<
  TaskBlockDecoded,
  "durationMinutes" | "startDate" | "startTime" | "workedMinutes"
>;
type ListedBlock = BlockTiming & Pick<TaskBlockDecoded, "id">;

/** Orders blocks by their local start, then ID, as the API lists them. */
function compareBlockStart(a: ListedBlock, b: ListedBlock): number {
  return (
    Temporal.PlainDate.compare(a.startDate, b.startDate) ||
    Temporal.PlainTime.compare(a.startTime, b.startTime) ||
    Number(a.id > b.id) - Number(a.id < b.id)
  );
}

/** The earliest block the user hasn't confirmed, if any. */
export function openBlock<T extends ListedBlock>(
  blocks: readonly T[]
): T | undefined {
  return blocks
    .filter((block) => block.workedMinutes === null)
    .sort(compareBlockStart)[0];
}

/**
 * The block a split task's own startDate, startTime and durationMinutes
 * copy: its open block, or its latest once every block is confirmed.
 */
export function mirroredBlock<T extends ListedBlock>(
  blocks: readonly T[]
): T | undefined {
  return openBlock(blocks) ?? [...blocks].sort(compareBlockStart).at(-1);
}

/** When the block ends in the user's time zone, over a clock change too. */
function blockEnd(
  block: BlockTiming,
  timeZone: string
): Temporal.ZonedDateTime {
  return block.startDate
    .toZonedDateTime({ plainTime: block.startTime, timeZone })
    .add({ minutes: block.durationMinutes });
}

interface BlockClock {
  now: Temporal.ZonedDateTime;
  timeZone: string;
}

/** An unconfirmed block that has ended; the user should say how long they worked. */
export function needsConfirming(block: BlockTiming, clock: BlockClock) {
  return (
    block.workedMinutes === null &&
    Temporal.ZonedDateTime.compare(
      blockEnd(block, clock.timeZone),
      clock.now
    ) <= 0
  );
}

export interface TaskBlockTotals {
  /** Unconfirmed blocks that have ended. */
  needsConfirmingMinutes: number;
  /** Unconfirmed blocks that haven't ended yet, including one under way. */
  plannedAheadMinutes: number;
  /** What the user confirmed. Elapsed time never counts on its own. */
  workedMinutes: number;
}

export function taskBlockTotals(
  blocks: readonly BlockTiming[],
  clock: BlockClock
): TaskBlockTotals {
  const totals: TaskBlockTotals = {
    needsConfirmingMinutes: 0,
    plannedAheadMinutes: 0,
    workedMinutes: 0,
  };
  for (const block of blocks) {
    if (block.workedMinutes !== null) {
      totals.workedMinutes += block.workedMinutes;
    } else if (needsConfirming(block, clock)) {
      totals.needsConfirmingMinutes += block.durationMinutes;
    } else {
      totals.plannedAheadMinutes += block.durationMinutes;
    }
  }
  return totals;
}
