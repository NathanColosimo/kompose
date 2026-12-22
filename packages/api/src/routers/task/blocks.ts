import * as Order from "effect/Order";
import { Temporal } from "temporal-polyfill";
import type {
  BlockWrite,
  Task,
  TaskBlock,
  UpdateTaskBlockInput,
} from "./contract";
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
  let insert: TaskBlock[] = [];
  let update: UpdateTaskBlockInput | undefined;
  let remove: string | undefined;
  if ("blockId" in input) {
    if ("block" in input) {
      update = input;
    } else {
      remove = input.blockId;
    }
  } else if (task.seriesMasterId || task.recurrence) {
    return "A repeating task can't have blocks.";
  } else if ("blocks" in input) {
    if (task.blocks.length) {
      return "This task already has blocks. Add a block instead.";
    }
    insert = input.blocks.map((slot) => ({ ...slot, workedMinutes: null }));
  } else {
    // Confirm the slot shown before the addition, even if the new block is earlier.
    const { block, workedMinutes, taskId } = input;
    const { blocks, startDate, startTime, durationMinutes } = task;
    if (!blocks.length && startDate && startTime) {
      insert.push({
        id: input.firstBlockId,
        startDate,
        startTime,
        durationMinutes,
        workedMinutes: workedMinutes ?? null,
      });
    } else if (workedMinutes !== undefined) {
      const open = blocks.find((each) => each.workedMinutes === null);
      if (open) {
        update = { block: { workedMinutes }, blockId: open.id, taskId };
      }
    }
    insert.push({ ...block, workedMinutes: null });
  }
  const kept = task.blocks
    .filter((block) => block.id !== remove)
    .map((block) =>
      block.id === update?.blockId ? { ...block, ...update.block } : block
    );
  return {
    insert,
    update,
    remove,
    schedule: blockSchedule([...kept, ...insert]),
  };
}
