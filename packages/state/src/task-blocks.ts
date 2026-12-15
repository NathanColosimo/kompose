import type { BlockSlot } from "@kompose/api/routers/task/blocks";
import {
  compareBlockStart,
  mirroredBlock,
  openBlock,
} from "@kompose/api/routers/task/blocks";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { haveTaskCoreFieldsChanged } from "./task-recurrence";
import { formatDuration, formatEventWhen } from "./temporal-utils";

/**
 * A split task's blocks on the client: where each shows, what the user has
 * worked, and what Add time and Split offer. See documents/task-blocks.md.
 */

export interface Clock {
  now: Temporal.ZonedDateTime;
  timeZone: string;
}

/** One place a task shows on the calendar. */
export interface TaskPlacement extends BlockSlot {
  /** The block it draws; null for a task not split, drawn from its own slot. */
  block: TaskBlockDecoded | null;
}

/** Each block of a split task, or a timed task's own slot. */
export function taskPlacements(task: TaskSelectDecoded): TaskPlacement[] {
  if (task.blocks.length > 0) {
    return task.blocks.map((block) => ({
      block,
      durationMinutes: block.durationMinutes,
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
      startDate: task.startDate,
      startTime: task.startTime,
    },
  ];
}

/**
 * Whether search opens the task's editor at this place: its own slot, or
 * the block a split task's row mirrors, which the calendar scrolls to.
 */
export function opensFromSearch({
  block,
  task,
}: {
  block: TaskBlockDecoded | null;
  task: TaskSelectDecoded;
}) {
  return block === null || block.id === mirroredBlock(task.blocks)?.id;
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

export type BlockState = "needsConfirming" | "planned" | "worked";

/**
 * Worked (confirmed), ended unconfirmed (the user should say how long they
 * worked), or still ahead or under way.
 */
export function blockState(
  block: TaskBlockDecoded,
  { now, timeZone }: Clock
): BlockState {
  if (block.workedMinutes !== null) {
    return "worked";
  }
  // Its end in the user's time zone, over a clock change too.
  const end = block.startDate
    .toZonedDateTime({ plainTime: block.startTime, timeZone })
    .add({ minutes: block.durationMinutes });
  return Temporal.ZonedDateTime.compare(end, now) <= 0
    ? "needsConfirming"
    : "planned";
}

/** "Worked 2h", "Didn't work" (confirmed as 0), "Needs confirming" or "Planned". */
export function blockStateLabel(
  block: TaskBlockDecoded,
  state: BlockState
): string {
  switch (state) {
    case "worked":
      return block.workedMinutes === 0
        ? "Didn't work"
        : `Worked ${formatDuration(block.workedMinutes ?? 0)}`;
    case "needsConfirming":
      return "Needs confirming";
    case "planned":
      return "Planned";
    default:
      return state satisfies never;
  }
}

/** Minutes in blocks that have ended unconfirmed: none of it counts as worked. */
export function needsConfirmingMinutes(
  blocks: TaskBlockDecoded[],
  clock: Clock
): number {
  let minutes = 0;
  for (const block of blocks) {
    if (blockState(block, clock) === "needsConfirming") {
      minutes += block.durationMinutes;
    }
  }
  return minutes;
}

/**
 * The block to ask about when the task is marked done: its latest that has
 * ended unconfirmed. Worked time is never assumed, so the apps ask "Count
 * the last block as worked?" before completing.
 */
export function blockToConfirmOnDone(
  task: TaskSelectDecoded,
  clock: Clock
): TaskBlockDecoded | undefined {
  return task.blocks
    .filter((block) => blockState(block, clock) === "needsConfirming")
    .at(-1);
}

/**
 * The task as an editor's save leaves it: its slot as edited, which also
 * moves a split task's shown block, as the server does. The editor's Time
 * section and its Done ask about the blocks as they will be.
 *
 * Only an edited slot moves a block: with none, the task row may lag a
 * block write still being sent, and would move the wrong block.
 */
export function withEditedSlot(
  task: TaskSelectDecoded,
  edits: Pick<TaskSelectDecoded, "durationMinutes" | "startDate" | "startTime">
): TaskSelectDecoded {
  const { durationMinutes, startDate, startTime } = edits;
  const slotted = { ...task, durationMinutes, startDate, startTime };
  const shown = mirroredBlock(task.blocks);
  if (
    !(
      shown &&
      startDate &&
      startTime &&
      haveTaskCoreFieldsChanged({ next: slotted, previous: task })
    )
  ) {
    return slotted;
  }
  const moved = { ...shown, durationMinutes, startDate, startTime };
  return {
    ...slotted,
    blocks: task.blocks
      .map((block) => (block === shown ? moved : block))
      .sort(compareBlockStart),
  };
}

/**
 * Whether moving the task's slot to another day can apply: a split task
 * moves by its open block, and once every block is confirmed, Add time
 * plans more.
 */
export function canMoveSlot(task: Pick<TaskSelectDecoded, "blocks">) {
  return task.blocks.length === 0 || openBlock(task.blocks) !== undefined;
}

/**
 * What a task's date field is called. A split task's slot is its next open
 * block's, or its last block's once every block is confirmed.
 */
export function slotLabel(isSplit: boolean, slotLocked: boolean) {
  if (!isSplit) {
    return "Start";
  }
  return slotLocked ? "Last block" : "Next block";
}

/** "Mon, Dec 14 · 9 – 11 AM", or without the day when it's today. */
export function slotWhen(slot: BlockSlot, timeZone: string): string {
  const start = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  return formatEventWhen(start, start.add({ minutes: slot.durationMinutes }));
}

/**
 * "1h of 4h": confirmed work (a block confirmed as 0 or not yet confirmed
 * adds none) out of every block's planned length.
 */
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
   * The block "Worked" confirms: the open block at the task's slot, null for
   * an unsplit task's slot, or undefined when nothing is left to confirm.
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
  // The block at the task's slot, which the form asks about. An edit can
  // move it onto or past another open block, so it isn't always the
  // earliest; two open blocks alike in all three look the same to the user.
  const confirmBlockId =
    task.blocks.length === 0
      ? null
      : task.blocks.find(
          (block) =>
            block.workedMinutes === null &&
            block.startDate.equals(startDate) &&
            block.startTime.equals(startTime) &&
            block.durationMinutes === durationMinutes
        )?.id;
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

/** Add time's answer to "Did you work on it?". */
export type WorkedChoice = "none" | "notYet" | "worked";

/** What Add time confirms, if anything; "Not yet" leaves the block unconfirmed. */
export function confirmedWork(
  draft: AddTimeDraft,
  worked: WorkedChoice,
  workedMinutes: number
) {
  if (draft.confirmBlockId === undefined || worked === "notYet") {
    return;
  }
  return {
    blockId: draft.confirmBlockId,
    workedMinutes: worked === "worked" ? workedMinutes : 0,
  };
}

/** How many blocks Split offers: up to 4, none shorter than 15 minutes. */
export function splitCounts(durationMinutes: number): number[] {
  return [2, 3, 4].filter((count) => durationMinutes >= count * 15);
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
