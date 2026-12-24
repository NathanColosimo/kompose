import * as Order from "effect/Order";
import { Temporal } from "temporal-polyfill";
import type { BlockWrite, Task, TaskBlock } from "./contract";

/**
 * The block a task's own startDate, startTime and durationMinutes copy: its
 * earliest open block, or its latest once every block is done.
 * `blocks` are earliest first, as the API lists them.
 */
function mirroredBlock(blocks: readonly TaskBlock[]) {
  return blocks.find((block) => !block.done) ?? blocks.at(-1);
}

/** Match tasks.list, including when two sessions move to the same minute.
 * Deleting the last block leaves the task's slot alone. */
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

/** The rows to write and the schedule they leave, for both the cache and the server. */
export function planBlockWrite(task: Omit<Task, "tags">, input: BlockWrite) {
  if ("blockId" in input) {
    const { blockId } = input;
    const patch = "block" in input ? input.block : undefined;
    const blocks = patch
      ? task.blocks.map((block) =>
          block.id === blockId ? { ...block, ...patch } : block
        )
      : task.blocks.filter((block) => block.id !== blockId);
    return { blockId, patch, schedule: blockSchedule(blocks) };
  }
  if (task.seriesMasterId || task.recurrence) {
    return "A repeating task can't have blocks.";
  }

  if ("blocks" in input && task.blocks.length) {
    return "This task already has blocks. Add a block instead.";
  }
  const slots = "blocks" in input ? input.blocks : [input.block];
  const insert = slots.map((slot) => ({ ...slot, done: false }));
  const { blocks, startDate, startTime, durationMinutes } = task;
  if ("firstBlockId" in input && !blocks.length && startDate && startTime) {
    insert.unshift({
      done: false,
      durationMinutes,
      id: input.firstBlockId,
      startDate,
      startTime,
    });
  }
  return { insert, schedule: blockSchedule([...blocks, ...insert]) };
}
