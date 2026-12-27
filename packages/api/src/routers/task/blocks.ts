import * as Order from "effect/Order";
import { Temporal } from "temporal-polyfill";
import type { BlockWrite, Task, TaskBlock } from "./contract";

export const MAX_BLOCK_MINUTES = 24 * 60;

/**
 * The block a task's own startDate, startTime and durationMinutes copy: its
 * earliest open block, or its latest once every block is done.
 * `blocks` are earliest first, as the API lists them.
 */
export function mirroredBlock(blocks: readonly TaskBlock[]) {
  return blocks.find((block) => !block.done) ?? blocks.at(-1);
}

/**
 * The blocks in the order tasks.list gives them, with the start and length
 * the task copies from them. No start or length when there are none: the
 * task keeps the slot it had.
 */
export function blockSchedule(unsorted: readonly TaskBlock[]) {
  const blocks = [...unsorted].sort(
    (a, b) =>
      Temporal.PlainDate.compare(a.startDate, b.startDate) ||
      Temporal.PlainTime.compare(a.startTime, b.startTime) ||
      Order.String(a.id, b.id)
  );
  const shown = mirroredBlock(blocks);
  if (!shown) {
    return { blocks };
  }
  const { durationMinutes, startDate, startTime } = shown;
  return { blocks, durationMinutes, startDate, startTime };
}

/**
 * What a block write does to a task, or why it's refused. The apps show the
 * result before saving, and the server checks and writes it.
 */
export function planBlockWrite(task: Omit<Task, "tags">, input: BlockWrite) {
  let given: { durationMinutes?: number }[] = [];
  if ("blocks" in input) {
    given = input.blocks;
  } else if ("block" in input) {
    given = [input.block];
  }
  if (given.some((block) => (block.durationMinutes ?? 0) > MAX_BLOCK_MINUTES)) {
    return "Enter no more than 24 hours (1,440 minutes).";
  }

  // Update or delete one block.
  if ("blockId" in input) {
    const blocks =
      "block" in input
        ? task.blocks.map((block) =>
            block.id === input.blockId ? { ...block, ...input.block } : block
          )
        : task.blocks.filter((block) => block.id !== input.blockId);
    return { schedule: blockSchedule(blocks) };
  }

  if (task.seriesMasterId || task.recurrence) {
    return "A repeating task can't have blocks.";
  }
  if ("blocks" in input && task.blocks.length > 0) {
    return "This task already has blocks. Add a block instead.";
  }
  const insert =
    "blocks" in input
      ? input.blocks.map((block) => ({ ...block, done: false }))
      : [{ ...input.block, done: false }];
  // "Add time" keeps the slot of a task without blocks, as its first one.
  if (
    "firstBlockId" in input &&
    task.blocks.length === 0 &&
    task.startDate &&
    task.startTime
  ) {
    if (task.durationMinutes < 1 || task.durationMinutes > MAX_BLOCK_MINUTES) {
      return "Add time keeps the original slot. Save the task with a duration of 1 to 1,440 minutes first.";
    }
    insert.unshift({
      done: false,
      durationMinutes: task.durationMinutes,
      id: input.firstBlockId,
      startDate: task.startDate,
      startTime: task.startTime,
    });
  }
  return { insert, schedule: blockSchedule([...task.blocks, ...insert]) };
}
