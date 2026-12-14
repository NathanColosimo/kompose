import { Temporal } from "temporal-polyfill";
import type { TaskBlockDecoded } from "./contract";

/**
 * Rules for a task split into scheduled blocks, shared by the server and the
 * apps. See documents/task-blocks.md.
 */

/** A block's place on the calendar, without its ID or confirmation. */
export type BlockSlot = Pick<
  TaskBlockDecoded,
  "durationMinutes" | "startDate" | "startTime"
>;

type ListedBlock = Pick<
  TaskBlockDecoded,
  "id" | "startDate" | "startTime" | "workedMinutes"
>;

/** Orders blocks by their local start, then ID, as the API lists them. */
export function compareBlockStart(a: ListedBlock, b: ListedBlock): number {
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
