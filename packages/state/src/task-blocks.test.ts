import { describe, expect, test } from "bun:test";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  addTimeDraft,
  blockToConfirmOnDone,
  confirmedWork,
  equalSplit,
  taskBlockTotals,
  taskPlacements,
  withEditedSlot,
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

/** A task split into a worked block today and a planned one tomorrow. */
const report = makeTask({
  blocks: [
    block("today", "2026-12-13 09:00", 120, 120),
    block("tomorrow", "2026-12-14 09:00", 120),
  ],
  startDate: date("2026-12-14"),
});

describe("add time later", () => {
  test("confirms today's slot, offers tomorrow at the same time, and counts only confirmed work", () => {
    const draft = addTimeDraft(makeTask(), noon);
    expect(draft?.confirmBlockId).toBeNull();
    // The block ended at 11:00, so all of it can have been worked.
    expect(draft?.workedMinutes).toBe(120);
    expect(draft?.next).toEqual({
      durationMinutes: 120,
      startDate: date("2026-12-14"),
      startTime: time("09:00"),
    });
    // After the server adds it: worked 2h out of 4h planned.
    expect(workedOfPlanned(report)).toBe("2h of 4h");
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

  test("confirms the block as an editor moved it, onto another open block's start", () => {
    // "z-moved" sorts after "a-short" at the same start.
    const split = makeTask({
      blocks: [
        block("z-moved", "2026-12-13 09:00", 45),
        block("a-short", "2026-12-13 10:00", 15),
      ],
      durationMinutes: 45,
    });
    // Moved to 10:00 in the editor, unsaved: the form asks about 10–10:45.
    const edited = withEditedSlot(split, {
      ...split,
      startTime: time("10:00"),
    });
    const draft = addTimeDraft(edited, noon);
    expect(draft?.current.startTime).toEqual(time("10:00"));
    expect(draft && confirmedWork(draft, "worked", 45)).toEqual({
      blockId: "z-moved",
      workedMinutes: 45,
    });
  });

  test("has nothing to confirm once every block is", () => {
    const allWorked = makeTask({
      blocks: [
        block("today", "2026-12-13 09:00", 120, 120),
        block("tomorrow", "2026-12-14 09:00", 120, 60),
      ],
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
  test("cuts the task into equal blocks on following days", () => {
    const task = makeTask({ durationMinutes: 240, startTime: time("13:00") });
    expect(equalSplit(task, 2)).toEqual([
      {
        durationMinutes: 120,
        startDate: date("2026-12-13"),
        startTime: time("13:00"),
      },
      {
        durationMinutes: 120,
        startDate: date("2026-12-14"),
        startTime: time("13:00"),
      },
    ]);
  });

  test("gives leftover minutes to the first block", () => {
    const lengths = equalSplit(makeTask({ durationMinutes: 100 }), 3).map(
      (slot) => slot.durationMinutes
    );
    expect(lengths).toEqual([34, 33, 33]);
  });
});

describe("taskBlockTotals", () => {
  const at = (zoned: string) => ({
    now: Temporal.ZonedDateTime.from(zoned),
    timeZone,
  });

  test("counts confirmed work, not elapsed time", () => {
    // Worked two hours today, two more planned tomorrow.
    expect(
      taskBlockTotals(report.blocks, at("2026-12-13T12:00[America/New_York]"))
    ).toEqual({
      needsConfirmingMinutes: 0,
      plannedAheadMinutes: 120,
      workedMinutes: 120,
    });
    // Tomorrow's block ended unconfirmed: it needs confirming, not worked.
    expect(
      taskBlockTotals(report.blocks, at("2026-12-14T11:00[America/New_York]"))
    ).toEqual({
      needsConfirmingMinutes: 120,
      plannedAheadMinutes: 0,
      workedMinutes: 120,
    });
  });

  test("counts a block under way as planned and 0 worked as confirmed", () => {
    const blocks = [
      block("a", "2026-12-13 09:00", 60, 0),
      block("b", "2026-12-13 11:00", 60),
    ];
    expect(
      taskBlockTotals(blocks, at("2026-12-13T11:30[America/New_York]"))
    ).toEqual({
      needsConfirmingMinutes: 0,
      plannedAheadMinutes: 60,
      workedMinutes: 0,
    });
  });

  test("ends a block that crosses midnight on the next day", () => {
    const blocks = [block("late", "2026-12-13 23:00", 120)];
    expect(
      taskBlockTotals(blocks, at("2026-12-14T00:30[America/New_York]"))
        .plannedAheadMinutes
    ).toBe(120);
    expect(
      taskBlockTotals(blocks, at("2026-12-14T01:00[America/New_York]"))
        .needsConfirmingMinutes
    ).toBe(120);
  });

  test("ends a block after its real length when clocks spring forward", () => {
    // 01:30 EST + 90 minutes is 04:00 EDT, not 03:00: 02:00-03:00 doesn't exist.
    const blocks = [block("dst", "2026-03-08 01:30", 90)];
    expect(
      taskBlockTotals(blocks, at("2026-03-08T03:30-04:00[America/New_York]"))
        .plannedAheadMinutes
    ).toBe(90);
    expect(
      taskBlockTotals(blocks, at("2026-03-08T04:00-04:00[America/New_York]"))
        .needsConfirmingMinutes
    ).toBe(90);
  });

  test("ends a block after its real length when clocks fall back", () => {
    // 00:30 EDT + 120 minutes is the second 01:30, in EST.
    const blocks = [block("dst", "2026-11-01 00:30", 120)];
    expect(
      taskBlockTotals(blocks, at("2026-11-01T01:15-05:00[America/New_York]"))
        .plannedAheadMinutes
    ).toBe(120);
    expect(
      taskBlockTotals(blocks, at("2026-11-01T01:45-05:00[America/New_York]"))
        .needsConfirmingMinutes
    ).toBe(120);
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

  test("asks about the shown block as an editor has it, unsaved", () => {
    const task = makeTask({
      blocks: [
        block("morning", "2026-12-13 09:00", 30),
        block("tomorrow", "2026-12-14 09:00", 30),
      ],
      durationMinutes: 30,
    });
    const edited = (slot: Partial<TaskSelectDecoded>) =>
      blockToConfirmOnDone(withEditedSlot(task, { ...task, ...slot }), noon);
    // Lengthened from 30 to 45 minutes, then Done: it asks about 45.
    expect(edited({ durationMinutes: 45 })?.durationMinutes).toBe(45);
    // Moved to this afternoon, then Done: it hasn't ended, so nothing.
    expect(edited({ startTime: time("15:00") })).toBeUndefined();
  });

  test("asks about the latest ended block once an edit moves one past another", () => {
    const task = makeTask({
      blocks: [
        block("first", "2026-12-13 09:00", 45),
        block("second", "2026-12-13 10:00", 15),
      ],
      durationMinutes: 45,
    });
    const moved = withEditedSlot(task, { ...task, startTime: time("11:00") });
    expect(blockToConfirmOnDone(moved, noon)?.id).toBe("first");
  });

  test("moves no block for an edit that leaves the slot as it was", () => {
    // Today's block confirmed a moment ago: the row still shows its slot
    // until the server answers, though tomorrow's is now the shown block.
    const pending = makeTask({
      blocks: [
        block("today", "2026-12-13 09:00", 120, 120),
        block("tomorrow", "2026-12-14 09:00", 120),
      ],
    });
    const retitled = { ...pending, title: "Report, retitled" };
    expect(withEditedSlot(pending, retitled).blocks).toEqual(pending.blocks);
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
