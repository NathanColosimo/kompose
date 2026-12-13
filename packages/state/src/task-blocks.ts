import type { BlockSlot } from "@kompose/api/routers/task/blocks";
import {
  needsConfirming,
  openBlock,
  settleBlocks,
} from "@kompose/api/routers/task/blocks";
import type {
  AddTaskBlockInput,
  TaskBlockDecoded,
  TaskSelectDecoded,
  UpdateTaskBlockInput,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { formatDuration } from "./temporal-utils";

/**
 * A split task's blocks on the client: where each shows, and the cache
 * changes the block mutations make before the server answers. The rules
 * (which block the task mirrors, when a task folds back) are the server's,
 * from `@kompose/api/routers/task/blocks`. See documents/task-blocks.md.
 */

interface Clock {
  now: Temporal.ZonedDateTime;
  timeZone: string;
}

/** One place a task shows on the calendar. */
export interface TaskPlacement extends BlockSlot {
  /** The block it draws; null for a task not split, drawn from its own slot. */
  block: TaskBlockDecoded | null;
  /** Stable while it moves: the block's ID, or the task's. */
  key: string;
}

/** Each block of a split task, or a timed task's own slot. */
export function taskPlacements(task: TaskSelectDecoded): TaskPlacement[] {
  if (task.blocks.length > 0) {
    return task.blocks.map((block) => ({
      block,
      durationMinutes: block.durationMinutes,
      key: block.id,
      startDate: block.startDate,
      startTime: block.startTime,
    }));
  }
  if (!(task.startDate && task.startTime)) {
    return [];
  }
  return [
    {
      block: null,
      durationMinutes: task.durationMinutes,
      key: task.id,
      startDate: task.startDate,
      startTime: task.startTime,
    },
  ];
}

/** Whether the task can be split or given more time: timed and not repeating. */
export function canScheduleBlocks(task: TaskSelectDecoded): boolean {
  return (
    task.startDate !== null &&
    task.startTime !== null &&
    task.seriesMasterId === null &&
    task.recurrence === null
  );
}

// ============================================================================
// Optimistic changes, as the server makes them
// ============================================================================

const newBlock = (slot: BlockSlot): TaskBlockDecoded => ({
  durationMinutes: slot.durationMinutes,
  id: uuidv7(),
  startDate: slot.startDate,
  startTime: slot.startTime,
  workedMinutes: null,
});

/** The task with these blocks, folded and mirrored as the server does. */
function withBlocks(
  task: TaskSelectDecoded,
  blocks: TaskBlockDecoded[]
): TaskSelectDecoded {
  const settled = settleBlocks(blocks);
  return {
    ...task,
    blocks: settled.blocks,
    durationMinutes: settled.slot?.durationMinutes ?? task.durationMinutes,
    startDate: settled.slot?.startDate ?? null,
    startTime: settled.slot?.startTime ?? null,
  };
}

/** `tasks.split`: the slots replace the task's own. */
export function applySplit(
  task: TaskSelectDecoded,
  slots: BlockSlot[]
): TaskSelectDecoded {
  return withBlocks(task, slots.map(newBlock));
}

/**
 * `tasks.addBlock`: a task not split yet keeps its slot as its first block,
 * which `confirmBlock` with a null ID confirms.
 */
export function applyAddBlock(
  task: TaskSelectDecoded,
  { block, confirmBlock }: Pick<AddTaskBlockInput, "block" | "confirmBlock">
): TaskSelectDecoded {
  const existing =
    task.blocks.length > 0
      ? task.blocks
      : taskPlacements(task).map((placement) => newBlock(placement));
  const targetId =
    confirmBlock?.blockId === null ? existing[0]?.id : confirmBlock?.blockId;
  return withBlocks(task, [
    ...existing.map((existingBlock) =>
      confirmBlock && existingBlock.id === targetId
        ? { ...existingBlock, workedMinutes: confirmBlock.workedMinutes }
        : existingBlock
    ),
    newBlock(block),
  ]);
}

/** `tasks.updateBlock`. */
export function applyUpdateBlock(
  task: TaskSelectDecoded,
  { blockId, block }: UpdateTaskBlockInput
): TaskSelectDecoded {
  return withBlocks(
    task,
    task.blocks.map((existing) =>
      existing.id === blockId
        ? {
            ...existing,
            durationMinutes: block.durationMinutes ?? existing.durationMinutes,
            startDate: block.startDate ?? existing.startDate,
            startTime: block.startTime ?? existing.startTime,
            workedMinutes:
              block.workedMinutes === undefined
                ? existing.workedMinutes
                : block.workedMinutes,
          }
        : existing
    )
  );
}

/** `tasks.deleteBlock`. */
export function applyDeleteBlock(
  task: TaskSelectDecoded,
  blockId: string
): TaskSelectDecoded {
  return withBlocks(
    task,
    task.blocks.filter((block) => block.id !== blockId)
  );
}

// ============================================================================
// What the apps offer
// ============================================================================

/**
 * The block to ask about when the task is marked done: its latest that has
 * ended unconfirmed. Worked time is never assumed, so the apps ask "Count
 * the last block as worked?" before completing.
 */
export function blockToConfirmOnDone(
  task: TaskSelectDecoded,
  clock: Clock
): TaskBlockDecoded | undefined {
  return task.blocks.filter((block) => needsConfirming(block, clock)).at(-1);
}

export type BlockState = "needsConfirming" | "planned" | "worked";

/** Worked (confirmed), ended unconfirmed, or still ahead or under way. */
export function blockState(block: TaskBlockDecoded, clock: Clock): BlockState {
  if (block.workedMinutes !== null) {
    return "worked";
  }
  return needsConfirming(block, clock) ? "needsConfirming" : "planned";
}

/** "Worked 2h", or "Didn't work" for a block confirmed as 0 minutes. */
export function workedLabel(workedMinutes: number): string {
  return workedMinutes === 0
    ? "Didn't work"
    : `Worked ${formatDuration(workedMinutes)}`;
}

/** "1h of 4h": confirmed work out of every block's planned length. */
export function workedOfPlanned(task: TaskSelectDecoded): string {
  let worked = 0;
  let planned = 0;
  for (const block of task.blocks) {
    worked += block.workedMinutes ?? 0;
    planned += block.durationMinutes;
  }
  return `${formatDuration(worked)} of ${formatDuration(planned)}`;
}

/** Minutes between the block's start and now, up to its length. */
function elapsedMinutes(slot: BlockSlot, { now, timeZone }: Clock): number {
  const start = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  const since = Math.floor(now.since(start).total({ unit: "minutes" }));
  return Math.min(slot.durationMinutes, Math.max(0, since));
}

export interface AddTimeDraft {
  /**
   * The block "Worked" confirms: the open block's ID, null for an unsplit
   * task's slot, or undefined when nothing is left to confirm.
   */
  confirmBlockId: string | null | undefined;
  /** The block worked in so far: the task's slot. */
  current: BlockSlot;
  /** The new block. */
  next: BlockSlot;
  /**
   * Suggested minutes worked: the current block's length, up to the time
   * that has passed. Null (leave unconfirmed) when it hasn't started.
   */
  workedMinutes: number | null;
}

/**
 * "Add time" for a timed task that isn't repeating: what it confirms and
 * suggests. The new block takes the task's length, at the current block's
 * time on the day after it (or after today, if that's later).
 */
export function addTimeDraft(task: TaskSelectDecoded, clock: Clock) {
  // The task's slot is its open block's (see documents/task-blocks.md), or,
  // in an editor, the slot as edited.
  const { durationMinutes, startDate, startTime } = task;
  if (!(startDate && startTime)) {
    return null;
  }
  const current = { durationMinutes, startDate, startTime };
  const confirmBlockId =
    task.blocks.length === 0 ? null : openBlock(task.blocks)?.id;
  const today = clock.now.toPlainDate();
  const after =
    Temporal.PlainDate.compare(startDate, today) > 0 ? startDate : today;
  const elapsed = elapsedMinutes(current, clock);
  return {
    confirmBlockId,
    current,
    next: {
      durationMinutes,
      startDate: after.add({ days: 1 }),
      startTime,
    },
    workedMinutes: confirmBlockId !== undefined && elapsed > 0 ? elapsed : null,
  } satisfies AddTimeDraft;
}

/**
 * The task's slot cut into `count` blocks of equal length (the first takes
 * any leftover minutes), at its time on consecutive days from its date.
 * The user then moves them where they belong.
 */
export function equalSplit(
  task: TaskSelectDecoded,
  count: number
): BlockSlot[] {
  const { durationMinutes, startDate, startTime } = task;
  if (!(startDate && startTime)) {
    return [];
  }
  const each = Math.floor(durationMinutes / count);
  const leftover = durationMinutes - each * count;
  return Array.from({ length: count }, (_, index) => ({
    durationMinutes: index === 0 ? each + leftover : each,
    startDate: startDate.add({ days: index }),
    startTime,
  }));
}
