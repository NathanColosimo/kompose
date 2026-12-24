import * as Order from "effect/Order";
import { Temporal } from "temporal-polyfill";
import type { BlockWrite, Task, TaskBlock } from "./contract";
import { mirroredBlock } from "./contract";

/** Match tasks.list, including when two sessions move to the same minute.
 * Deleting the last block leaves the task's slot alone. */
export function blockSchedule(unsorted: readonly TaskBlock[]) {
  const blocks = [...unsorted].sort(
    (a, b) =>
      Temporal.PlainDate.compare(a.startDate, b.startDate) ||
      Temporal.PlainTime.compare(a.startTime, b.startTime) ||
      Order.String(a.id, b.id)
  );
  return { blocks, ...mirroredSlot(blocks) };
}

export function mirroredSlot(blocks: readonly TaskBlock[]) {
  const shown = mirroredBlock(blocks);
  if (!shown) {
    return;
  }
  const { durationMinutes, startDate, startTime } = shown;
  return { durationMinutes, startDate, startTime };
}

/** The rows to write and the schedule they leave, for both the cache and the server. */
export function planBlockWrite(
  task: Pick<
    Task,
    | "blocks"
    | "durationMinutes"
    | "startDate"
    | "startTime"
    | "seriesMasterId"
    | "recurrence"
  >,
  input: BlockWrite
) {
  if ("blockId" in input) {
    if ("block" in input) {
      const blocks = task.blocks.map((block) =>
        block.id === input.blockId ? { ...block, ...input.block } : block
      );
      return { update: input, schedule: blockSchedule(blocks) };
    }
    const blocks = task.blocks.filter((block) => block.id !== input.blockId);
    return { remove: input.blockId, schedule: blockSchedule(blocks) };
  }
  if (task.seriesMasterId || task.recurrence) {
    return "A repeating task can't have blocks.";
  }

  let insert: TaskBlock[];
  if ("blocks" in input) {
    if (task.blocks.length) {
      return "This task already has blocks. Add a block instead.";
    }
    insert = input.blocks.map((slot) => ({ ...slot, done: false }));
  } else {
    insert = [{ ...input.block, done: false }];
    const { blocks, startDate, startTime, durationMinutes } = task;
    if (!blocks.length && startDate && startTime) {
      insert.unshift({
        done: false,
        durationMinutes,
        id: input.firstBlockId,
        startDate,
        startTime,
      });
    }
  }
  return { insert, schedule: blockSchedule([...task.blocks, ...insert]) };
}
