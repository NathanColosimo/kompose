import { describe, expect, test } from "bun:test";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  addTimeDraft,
  applyAddBlock,
  applyDeleteBlock,
  applySplit,
  applyUpdateBlock,
  blockToConfirmOnDone,
  equalSplit,
  taskPlacements,
  workedOfPlanned,
} from "./task-blocks";

const timeZone = "America/New_York";
const date = Temporal.PlainDate.from;
const time = Temporal.PlainTime.from;
/** Today at 12:00, after a 9:00–11:00 block. */
const noon = {
  now: Temporal.ZonedDateTime.from("2026-12-13T12:00[America/New_York]"),
  timeZone,
};

function makeTask(fields: Partial<TaskSelectDecoded> = {}): TaskSelectDecoded {
  return {
    blocks: [],
    createdAt: Temporal.Instant.from("2026-12-01T00:00:00Z"),
    description: null,
    dueDate: null,
    durationMinutes: 120,
    id: "task",
    isException: false,
    links: [],
    recurrence: null,
    seriesMasterId: null,
    startDate: date("2026-12-13"),
    startTime: time("09:00"),
    status: "todo",
    tags: [],
    title: "Report",
    updatedAt: Temporal.Instant.from("2026-12-01T00:00:00Z"),
    userId: "user",
    ...fields,
  };
}

function block(
  id: string,
  start: string,
  durationMinutes: number,
  workedMinutes: number | null = null
): TaskBlockDecoded {
  const [day = "", clock = ""] = start.split(" ");
  return {
    durationMinutes,
    id,
    startDate: date(day),
    startTime: time(clock),
    workedMinutes,
  };
}

/** Blocks as "date time length worked" and the task's own slot. */
function shape(task: TaskSelectDecoded) {
  return {
    blocks: task.blocks.map(
      (b) =>
        `${b.startDate} ${b.startTime.toString().slice(0, 5)} ${b.durationMinutes} ${b.workedMinutes ?? "-"}`
    ),
    slot: `${task.startDate} ${task.startTime?.toString().slice(0, 5)} ${task.durationMinutes}`,
  };
}

/** A task split into a worked block today and a planned one tomorrow. */
const report = makeTask({
  blocks: [
    block("today", "2026-12-13 09:00", 120, 120),
    block("tomorrow", "2026-12-14 09:00", 120),
  ],
  startDate: date("2026-12-14"),
});

describe("add time later", () => {
  test("keeps today's worked block and adds tomorrow's, which the task then shows", () => {
    const draft = addTimeDraft(makeTask(), noon);
    expect(draft).not.toBeNull();
    if (!draft) {
      return;
    }
    expect(draft.confirmBlockId).toBeNull();
    // The block ended at 11:00, so all of it can have been worked.
    expect(draft.workedMinutes).toBe(120);
    const added = applyAddBlock(makeTask(), {
      block: draft.next,
      confirmBlock: { blockId: null, workedMinutes: 120 },
    });
    expect(shape(added)).toEqual({
      blocks: ["2026-12-13 09:00 120 120", "2026-12-14 09:00 120 -"],
      slot: "2026-12-14 09:00 120",
    });
    expect(workedOfPlanned(added)).toBe("2h of 4h");
  });

  test("suggests only the time that has passed in a block under way", () => {
    const draft = addTimeDraft(makeTask({ startTime: time("11:30") }), noon);
    expect(draft?.workedMinutes).toBe(30);
  });

  test("suggests nothing worked for a block that hasn't started", () => {
    const draft = addTimeDraft(makeTask({ startTime: time("15:00") }), noon);
    expect(draft?.workedMinutes).toBeNull();
    expect(draft?.next.startDate).toEqual(date("2026-12-14"));
  });

  test("confirms a split task's open block, and plans the day after it", () => {
    const draft = addTimeDraft(report, noon);
    expect(draft?.confirmBlockId).toBe("tomorrow");
    expect(draft?.workedMinutes).toBeNull();
    expect(draft?.next.startDate).toEqual(date("2026-12-15"));
  });

  test("starts from the open block as an editor shows it, unsaved", () => {
    const split = makeTask({
      blocks: [
        block("morning", "2026-12-13 09:00", 120),
        block("later", "2026-12-15 09:00", 120),
      ],
    });
    // Moved to 3 PM in the editor: nothing of it has happened by noon.
    const draft = addTimeDraft({ ...split, startTime: time("15:00") }, noon);
    expect(draft?.confirmBlockId).toBe("morning");
    expect(draft?.workedMinutes).toBeNull();
    expect(draft?.next.startTime).toEqual(time("15:00"));
  });

  test("has nothing to confirm once every block is", () => {
    const allWorked = applyUpdateBlock(report, {
      block: { workedMinutes: 60 },
      blockId: "tomorrow",
    });
    const draft = addTimeDraft(allWorked, noon);
    expect(draft?.confirmBlockId).toBeUndefined();
    expect(draft?.workedMinutes).toBeNull();
  });

  test("isn't offered for a task without a time", () => {
    expect(addTimeDraft(makeTask({ startTime: null }), noon)).toBeNull();
  });
});

describe("split upfront", () => {
  test("cuts the task into equal blocks on following days, and shows the first", () => {
    const task = makeTask({ durationMinutes: 240, startTime: time("13:00") });
    const split = applySplit(task, equalSplit(task, 2));
    expect(shape(split)).toEqual({
      blocks: ["2026-12-13 13:00 120 -", "2026-12-14 13:00 120 -"],
      slot: "2026-12-13 13:00 120",
    });
  });

  test("gives leftover minutes to the first block", () => {
    const lengths = equalSplit(makeTask({ durationMinutes: 100 }), 3).map(
      (slot) => slot.durationMinutes
    );
    expect(lengths).toEqual([34, 33, 33]);
  });
});

describe("changing a block", () => {
  test("correcting worked time leaves the planned total alone", () => {
    const corrected = applyUpdateBlock(report, {
      block: { workedMinutes: 60 },
      blockId: "today",
    });
    expect(workedOfPlanned(corrected)).toBe("1h of 4h");
  });

  test("moving a worked block keeps its minutes, and the task keeps showing the open one", () => {
    const moved = applyUpdateBlock(report, {
      block: { startTime: time("08:00") },
      blockId: "today",
    });
    expect(shape(moved)).toEqual({
      blocks: ["2026-12-13 08:00 120 120", "2026-12-14 09:00 120 -"],
      slot: "2026-12-14 09:00 120",
    });
  });

  test("moving the open block before another makes that one the task's next", () => {
    const task = makeTask({
      blocks: [
        block("a", "2026-12-14 09:00", 60),
        block("b", "2026-12-15 09:00", 30),
      ],
      startDate: date("2026-12-14"),
    });
    const moved = applyUpdateBlock(task, {
      block: { startDate: date("2026-12-16") },
      blockId: "a",
    });
    expect(shape(moved).slot).toBe("2026-12-15 09:00 30");
  });

  test("a task left with one unconfirmed block is an ordinary task again", () => {
    const task = makeTask({
      blocks: [
        block("a", "2026-12-14 09:00", 60),
        block("b", "2026-12-15 10:00", 30),
      ],
    });
    expect(shape(applyDeleteBlock(task, "a"))).toEqual({
      blocks: [],
      slot: "2026-12-15 10:00 30",
    });
  });

  test("a lone worked block stays, so the work stays visible", () => {
    expect(shape(applyDeleteBlock(report, "tomorrow"))).toEqual({
      blocks: ["2026-12-13 09:00 120 120"],
      slot: "2026-12-13 09:00 120",
    });
  });

  test("deleting the last block leaves the task unscheduled", () => {
    const lone = applyDeleteBlock(report, "tomorrow");
    const gone = applyDeleteBlock(lone, "today");
    expect(gone.blocks).toEqual([]);
    expect(gone.startDate).toBeNull();
    expect(gone.startTime).toBeNull();
  });
});

describe("completing", () => {
  test("asks about the latest block that ended unconfirmed", () => {
    const task = makeTask({
      blocks: [
        block("earlier", "2026-12-11 09:00", 60),
        block("morning", "2026-12-13 09:00", 90),
        block("afternoon", "2026-12-13 15:00", 60),
      ],
    });
    expect(blockToConfirmOnDone(task, noon)?.id).toBe("morning");
  });

  test("asks nothing when every ended block is confirmed", () => {
    expect(blockToConfirmOnDone(report, noon)).toBeUndefined();
  });
});

test("a split task shows each block, keyed by it; an untimed task shows none", () => {
  expect(taskPlacements(report).map((place) => place.key)).toEqual([
    "today",
    "tomorrow",
  ]);
  expect(taskPlacements(makeTask()).map((place) => place.key)).toEqual([
    "task",
  ]);
  expect(taskPlacements(makeTask({ startTime: null }))).toEqual([]);
});
