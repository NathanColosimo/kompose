import { expect } from "bun:test";
import {
  blockSchedule,
  planBlockWrite,
} from "@kompose/api/routers/task/blocks";
import { Temporal } from "temporal-polyfill";
import {
  blockMinutes,
  blockState,
  equalSplit,
  splitCounts,
  suggestedBlock,
} from "../src/task-blocks";
import { shown, taskWith } from "./blocks-support";

/** The rules the three generated suites check. Each builds its own inputs. */

/** A block: `day` counts from 1 January 2026, `time` is in quarter hours. */
export interface Block {
  day: number;
  done: boolean;
  minutes: number;
  time: number;
}

/** A task: without a `time` it has no slot of its own. */
export interface TaskInput {
  blocks: Block[];
  day: number;
  minutes: number;
  repeats: "master" | "no" | "occurrence";
  time: number | undefined;
}

export const ZONES = ["UTC", "Asia/Kolkata", "America/Phoenix"] as const;
const MOST_MINUTES = 24 * 60;

const date = (day: number) =>
  Temporal.PlainDate.from("2026-01-01").add({ days: day });
const clock = (quarters: number) =>
  Temporal.PlainTime.from("00:00").add({ minutes: quarters * 15 });
const slotOf = ({ day, minutes, time }: Omit<Block, "done">) => ({
  durationMinutes: minutes,
  startDate: date(day),
  startTime: clock(time),
});
const blocksOf = (blocks: Block[]) =>
  blocks.map((block, index) => ({
    ...slotOf(block),
    done: block.done,
    id: `b${index}`,
  }));
const taskOf = (input: TaskInput) =>
  taskWith({
    // As the API lists them.
    blocks: blockSchedule(blocksOf(input.blocks)).blocks,
    durationMinutes: input.minutes,
    recurrence:
      input.repeats === "master" ? { freq: "DAILY", interval: 1 } : null,
    seriesMasterId: input.repeats === "no" ? null : "master",
    startDate: date(input.day),
    startTime: input.time === undefined ? null : clock(input.time),
  });

type Slot = ReturnType<typeof slotOf>;
const when = ({
  startDate,
  startTime,
}: Pick<Slot, "startDate" | "startTime">) =>
  startDate.toPlainDateTime(startTime).toString();

/**
 * "earliest first", and the task copies "its earliest open block, or its
 * latest once every block is done".
 */
function isScheduleOf(
  schedule: ReturnType<typeof blockSchedule>,
  expected: Parameters<typeof shown>[0]
) {
  expect(shown(schedule.blocks).sort()).toEqual(shown(expected).sort());
  const starts = schedule.blocks.map(when);
  expect(starts).toEqual([...starts].sort());
  const { durationMinutes, startDate, startTime } = schedule;
  if (expected.length === 0) {
    expect(startDate ?? startTime ?? durationMinutes).toBeUndefined();
    return;
  }
  if (!(startDate && startTime)) {
    throw new Error("The task has blocks and no start");
  }
  const open = schedule.blocks.filter(({ done }) => !done);
  const from = open.length > 0 ? open : schedule.blocks;
  const start = when({ startDate, startTime });
  expect(
    from.some(
      (block) =>
        when(block) === start && block.durationMinutes === durationMinutes
    )
  ).toBe(true);
  expect(
    from.every((block) =>
      open.length > 0 ? when(block) >= start : when(block) <= start
    )
  ).toBe(true);
}

export function taskCopiesABlock(blocks: Block[]) {
  isScheduleOf(blockSchedule(blocksOf(blocks)), blocksOf(blocks));
}

/** Existing blocks stay; a timed task with none keeps its slot as one. */
export function addingKeepsTheRest({
  block,
  task: input,
}: {
  block: Omit<Block, "done">;
  task: TaskInput;
}) {
  const task = taskOf(input);
  const added = { ...slotOf(block), id: "new" };
  const plan = planBlockWrite(task, {
    block: added,
    firstBlockId: "first",
    taskId: task.id,
  });
  if (input.repeats !== "no" || block.minutes > MOST_MINUTES) {
    expect(plan).toBeString();
    return;
  }
  if (typeof plan === "string") {
    throw new Error(plan);
  }
  const insert = [{ ...added, done: false }];
  if (input.blocks.length === 0 && input.time !== undefined) {
    const own = { ...slotOf({ ...input, time: input.time }), done: false };
    insert.push({ ...own, id: "first" });
  }
  expect(shown(plan.insert ?? []).sort()).toEqual(shown(insert).sort());
  isScheduleOf(plan.schedule, [...task.blocks, ...insert]);
}

export function splittingWritesTheParts({
  parts,
  task: input,
}: {
  parts: Omit<Block, "done">[];
  task: TaskInput;
}) {
  const task = taskOf(input);
  const blocks = parts.map((part, index) => ({
    ...slotOf(part),
    id: `new${index}`,
  }));
  const plan = planBlockWrite(task, { blocks, taskId: task.id });
  if (
    input.repeats !== "no" ||
    input.blocks.length > 0 ||
    parts.some(({ minutes }) => minutes > MOST_MINUTES)
  ) {
    expect(plan).toBeString();
    return;
  }
  if (typeof plan === "string") {
    throw new Error(plan);
  }
  expect(shown(plan.insert ?? [])).toEqual(shown(blocks));
  isScheduleOf(plan.schedule, blocks);
}

/** Changing or deleting one block leaves the others as they were. */
export function onlyThatBlockChanges({
  blocks: given,
  change,
  index,
}: {
  blocks: Block[];
  change: { done?: boolean; minutes?: number };
  index: number;
}) {
  const task = taskWith({ blocks: blockSchedule(blocksOf(given)).blocks });
  const blockId = `b${index % given.length}`;
  const others = task.blocks.filter(({ id }) => id !== blockId);
  const removed = planBlockWrite(task, { blockId, taskId: task.id });
  if (typeof removed === "string") {
    throw new Error(removed);
  }
  expect(removed.insert).toBeUndefined();
  isScheduleOf(removed.schedule, others);

  const { done, minutes } = change;
  const block = {
    ...(done === undefined ? {} : { done }),
    ...(minutes === undefined ? {} : { durationMinutes: minutes }),
  };
  const changed = planBlockWrite(task, { block, blockId, taskId: task.id });
  if (minutes !== undefined && minutes > MOST_MINUTES) {
    expect(changed).toBeString();
    return;
  }
  if (typeof changed === "string") {
    throw new Error(changed);
  }
  expect(changed.insert).toBeUndefined();
  const before = task.blocks.filter(({ id }) => id === blockId);
  isScheduleOf(changed.schedule, [
    ...others,
    ...before.map((old) => ({ ...old, ...block })),
  ]);
}

/**
 * "blocks of equal length (the first takes any leftover minutes), at its
 * time on consecutive days"; offered when "none is shorter than 15 minutes".
 */
export function splitsAreEqual({
  count,
  ...rest
}: Omit<Block, "done"> & { count: number }) {
  const task = slotOf(rest);
  const parts = equalSplit(task, count);
  expect(parts).toHaveLength(count);
  expect(new Set(parts.map(({ id }) => id)).size).toBe(count);
  const lengths = parts.map(({ durationMinutes }) => durationMinutes);
  const [first = 0, ...others] = lengths;
  expect(lengths.reduce((sum, length) => sum + length)).toBe(rest.minutes);
  for (const [index, length] of others.entries()) {
    expect(length).toBe(others[0] ?? 0);
    expect(first - length).toBeWithin(0, count);
    const part = parts[index + 1];
    expect(part?.startDate.toString()).toBe(
      date(rest.day + index + 1).toString()
    );
    expect(part?.startTime.equals(task.startTime)).toBe(true);
  }
  expect(when(parts[0] ?? task)).toBe(when(task));
  expect(splitCounts(rest.minutes).includes(count)).toBe(
    Math.min(...lengths) >= 15
  );
}

/** "A done block counts its full duration as worked", an open one doesn't. */
export function minutesAddUp({
  blocks: given,
  minutes,
}: {
  blocks: Block[];
  minutes: number;
}) {
  const blocks = blocksOf(given);
  const { total, worked } = blockMinutes({ blocks, durationMinutes: minutes });
  if (given.length === 0) {
    expect({ total, worked }).toEqual({ total: minutes, worked: 0 });
    return;
  }
  // The other way round: ticking or removing one moves exactly its minutes.
  for (const [index, block] of blocks.entries()) {
    const ticked = blocks.with(index, { ...block, done: !block.done });
    expect(blockMinutes({ blocks: ticked, durationMinutes: minutes })).toEqual({
      total,
      worked: worked + (block.done ? -1 : 1) * block.durationMinutes,
    });
  }
  const undone = blocks.map((block) => ({ ...block, done: false }));
  expect(blockMinutes({ blocks: undone, durationMinutes: 1 }).worked).toBe(0);
  const all = blocks.map((block) => ({ ...block, done: true }));
  const everything = blockMinutes({ blocks: all, durationMinutes: 1 });
  expect(everything).toEqual({ total, worked: total });
}

/** "Unmarked: the block has ended and the user hasn't said it was worked." */
export function stateFollowsTheClock({
  done,
  endedAgo,
  minutes,
  time,
  zone,
}: Omit<Block, "day"> & { endedAgo: number; zone: string }) {
  // Works back from the present to when the block started.
  const now = date(0).toZonedDateTime({
    plainTime: clock(time),
    timeZone: zone,
  });
  const start = now.subtract({ minutes: endedAgo + minutes });
  const block = {
    done,
    durationMinutes: minutes,
    id: "b",
    startDate: start.toPlainDate(),
    startTime: start.toPlainTime(),
  };
  const open = endedAgo >= 0 ? "unmarked" : "planned";
  expect(blockState(block, now)).toBe(done ? "worked" : open);
}

/**
 * "at its time on the day after it, or after today if that's later", held
 * inside a parent's dates.
 */
export function suggestsTheNextDay({
  due,
  opens,
  today,
  ...task
}: Omit<Block, "done"> & {
  /** Days from the parent's first day to its due date. */
  due: number;
  opens: number;
  today: number;
}) {
  const suggested = suggestedBlock(slotOf(task), date(today));
  const next = [task.day, today].sort((a, b) => a - b).at(-1) as number;
  const expected = { ...slotOf(task), startDate: date(next + 1) };
  expect(shown([suggested])).toEqual(shown([expected]));

  const parent = taskWith({
    dueDate: date(opens + due),
    startDate: date(opens),
  });
  const held = suggestedBlock(slotOf(task), date(today), parent);
  const first = date(opens).toString();
  const last = date(opens + due).toString();
  const free = suggested.startDate.toString();
  if (free < first) {
    expect(held.startDate.toString()).toBe(first);
  } else {
    expect(held.startDate.toString()).toBe([free, last].sort()[0] ?? "");
  }
}
