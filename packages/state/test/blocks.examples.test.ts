import { expect, test } from "bun:test";
import {
  blockSchedule,
  planBlockWrite,
} from "@kompose/api/routers/task/blocks";
import type { BlockWrite, Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  blockDetail,
  blockMinutes,
  blockState,
  blockTotalLabel,
  equalSplit,
  splitCounts,
  suggestedBlock,
} from "../src/task-blocks";
import { shown, slot, taskWith } from "./blocks-support";

const monday = { ...slot("2026-01-05", "09:00"), done: false, id: "mon" };
const tuesday = { ...slot("2026-01-06", "14:00", 90), done: false, id: "tue" };
const evening = { ...slot("2026-01-06", "19:00", 30), done: false, id: "eve" };

function plan(task: Task, input: BlockWrite) {
  const result = planBlockWrite(task, input);
  if (typeof result === "string") {
    throw new Error(result);
  }
  return result;
}

test("a task copies its earliest open block", () => {
  const done = { ...monday, done: true };
  const schedule = blockSchedule([evening, tuesday, done]);
  expect(schedule.blocks.map(({ id }) => id)).toEqual(["mon", "tue", "eve"]);
  const { blocks: _, ...copied } = schedule;
  expect(copied).toEqual(slot("2026-01-06", "14:00", 90));
});

test("a task copies its latest block once all are done", () => {
  const schedule = blockSchedule([
    { ...evening, done: true },
    { ...monday, done: true },
  ]);
  const { blocks: _, ...copied } = schedule;
  expect(copied).toEqual(slot("2026-01-06", "19:00", 30));
});

test("adding time keeps a timed task's own slot as its first block", () => {
  const { insert, schedule } = plan(taskWith(), {
    block: { ...slot("2026-01-06", "14:00", 90), id: "new" },
    firstBlockId: "first",
    taskId: "task",
  });
  const both = [
    "first 2026-01-05 09:00:00 60 open",
    "new 2026-01-06 14:00:00 90 open",
  ];
  expect(shown(insert ?? [])).toEqual(both);
  expect(shown(schedule.blocks)).toEqual(both);
  expect(schedule.startDate?.toString()).toBe("2026-01-05");
});

test("adding time to a task without a time, or with blocks, adds one", () => {
  const input = {
    block: { ...slot("2026-01-04", "14:00", 90), id: "new" },
    firstBlockId: "first",
    taskId: "task",
  };
  const added = ["new 2026-01-04 14:00:00 90 open"];
  const untimed = plan(taskWith({ startTime: null }), input);
  expect(shown(untimed.insert ?? [])).toEqual(added);
  const { insert, schedule } = plan(taskWith({ blocks: [monday] }), input);
  expect(shown(insert ?? [])).toEqual(added);
  expect(schedule.blocks.map(({ id }) => id)).toEqual(["new", "mon"]);
  expect(schedule.startDate?.toString()).toBe("2026-01-04");
});

test("a repeating task, or one with blocks, can't be split", () => {
  const split = {
    blocks: [
      { ...slot("2026-01-05", "09:00", 30), id: "one" },
      { ...slot("2026-01-06", "09:00", 30), id: "two" },
    ],
    taskId: "task",
  };
  expect(shown(plan(taskWith(), split).insert ?? [])).toEqual([
    "one 2026-01-05 09:00:00 30 open",
    "two 2026-01-06 09:00:00 30 open",
  ]);
  const repeating = "A repeating task can't have blocks.";
  expect(planBlockWrite(taskWith({ seriesMasterId: "task" }), split)).toBe(
    repeating
  );
  expect(
    planBlockWrite(
      taskWith({ recurrence: { freq: "DAILY", interval: 1 } }),
      split
    )
  ).toBe(repeating);
  expect(planBlockWrite(taskWith({ blocks: [monday] }), split)).toBe(
    "This task already has blocks. Add a block instead."
  );
});

test("a block can be 24 hours long and no longer", () => {
  const task = taskWith({ blocks: [monday] });
  const add = (minutes: number) =>
    planBlockWrite(task, {
      block: { ...slot("2026-01-06", "09:00", minutes), id: "new" },
      firstBlockId: "first",
      taskId: "task",
    });
  const refusal = "Enter no more than 24 hours (1,440 minutes).";
  expect(add(1440)).not.toBeString();
  expect(add(1441)).toBe(refusal);
  expect(
    planBlockWrite(task, {
      block: { durationMinutes: 1441 },
      blockId: "mon",
      taskId: "task",
    })
  ).toBe(refusal);
  expect(
    planBlockWrite(taskWith(), {
      blocks: [{ ...slot("2026-01-06", "09:00", 1441), id: "new" }],
      taskId: "task",
    })
  ).toBe(refusal);
});

test("changing a block changes only it, and moves the task on", () => {
  const { insert, schedule } = plan(taskWith({ blocks: [monday, tuesday] }), {
    block: { done: true },
    blockId: "mon",
    taskId: "task",
  });
  expect(insert).toBeUndefined();
  expect(shown(schedule.blocks)).toEqual([
    "mon 2026-01-05 09:00:00 60 done",
    "tue 2026-01-06 14:00:00 90 open",
  ]);
  expect(schedule.startDate?.toString()).toBe("2026-01-06");
});

test("deleting the last block leaves the task at the slot it had", () => {
  const input = { blockId: "mon", taskId: "task" };
  const one = plan(taskWith({ blocks: [monday, tuesday] }), input);
  expect(one.schedule.blocks.map(({ id }) => id)).toEqual(["tue"]);
  expect(one.schedule.durationMinutes).toBe(90);
  const none = plan(taskWith({ blocks: [monday] }), input);
  expect(none.schedule).toEqual({ blocks: [] });
});

test("an equal split gives the first part the leftover minutes", () => {
  const parts = equalSplit(slot("2026-01-30", "09:00", 101), 3);
  expect(shown(parts.map((part) => ({ ...part, id: "part" })))).toEqual([
    "part 2026-01-30 09:00:00 35 open",
    "part 2026-01-31 09:00:00 33 open",
    "part 2026-02-01 09:00:00 33 open",
  ]);
  expect(new Set(parts.map(({ id }) => id)).size).toBe(3);
  expect([29, 30, 45, 60].map(splitCounts)).toEqual([
    [],
    [2],
    [2, 3],
    [2, 3, 4],
  ]);
});

test("a block waits for an answer from the moment it ends", () => {
  const late = { ...slot("2026-01-05", "23:30", 60), done: false, id: "late" };
  const at = (time: string) =>
    Temporal.ZonedDateTime.from(`2026-01-06T${time}[America/New_York]`);
  expect(blockState(late, at("00:29"))).toBe("planned");
  expect(blockState(late, at("00:30"))).toBe("unmarked");
  expect(blockState({ ...late, done: true }, at("00:00"))).toBe("worked");
  const icons = { unmarked: "?", worked: "ok" };
  expect(blockDetail(null, at("00:30"), icons)).toEqual([]);
  expect(blockDetail(late, at("00:00"), icons)).toEqual([]);
  expect(blockDetail(late, at("00:30"), icons)).toEqual([
    { icon: "?", label: "Worked 1h?", needsLabel: true },
  ]);
  expect(blockDetail({ ...late, done: true }, at("00:30"), icons)).toEqual([
    { icon: "ok", label: "Worked 1h", needsLabel: true },
  ]);
});

test("a task's total counts its blocks, and how much of them is worked", () => {
  const worked = { ...monday, done: true };
  const label = (blocks: Task["blocks"]) =>
    blockTotalLabel({ blocks, durationMinutes: 45 });
  expect(label([])).toBe("45m");
  expect(label([monday, tuesday])).toBe("2h 30m");
  expect(label([worked, tuesday])).toBe("1h of 2h 30m worked");
  expect(label([worked])).toBe("1h worked");
  expect(
    blockMinutes({ blocks: [worked, tuesday], durationMinutes: 45 })
  ).toEqual({ total: 150, worked: 60 });
});

test("the next block is suggested for the day after the task or today", () => {
  const task = slot("2026-01-05", "09:00", 45);
  const on = (today: string, dueDate?: string) => {
    const parent = dueDate
      ? taskWith({ dueDate: Temporal.PlainDate.from(dueDate) })
      : undefined;
    const block = suggestedBlock(task, Temporal.PlainDate.from(today), parent);
    expect(block).toMatchObject({ durationMinutes: 45 });
    expect(block.startTime.toString()).toBe("09:00:00");
    return block.startDate.toString();
  };
  expect(on("2026-01-01")).toBe("2026-01-06");
  expect(on("2026-01-05")).toBe("2026-01-06");
  expect(on("2026-01-09")).toBe("2026-01-10");
  expect(on("2026-01-09", "2026-01-08")).toBe("2026-01-08");
});
