import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { mirroredBlock, needsConfirming, taskBlockTotals } from "./blocks";

const timeZone = "America/New_York";

function block(
  start: string,
  durationMinutes: number,
  workedMinutes: number | null = null
) {
  const [date = "", time = ""] = start.split(" ");
  return {
    durationMinutes,
    id: crypto.randomUUID(),
    startDate: Temporal.PlainDate.from(date),
    startTime: Temporal.PlainTime.from(time),
    workedMinutes,
  };
}

const at = (zoned: string) => ({
  now: Temporal.ZonedDateTime.from(zoned),
  timeZone,
});

describe("mirroredBlock", () => {
  test("is the earliest unconfirmed block", () => {
    const blocks = [
      block("2026-12-15 09:00", 60),
      block("2026-12-14 23:00", 60),
      block("2026-12-13 09:00", 60, 60),
    ];
    expect(mirroredBlock(blocks)).toBe(blocks[1]);
  });

  test("is the latest block once every block is confirmed", () => {
    const blocks = [
      block("2026-12-14 09:00", 60, 30),
      block("2026-12-14 13:00", 60, 0),
      block("2026-12-13 09:00", 60, 60),
    ];
    expect(mirroredBlock(blocks)).toBe(blocks[1]);
  });

  test("breaks a tie at the same start by ID, as the API lists blocks", () => {
    const blocks = [
      block("2026-12-14 09:00", 60),
      block("2026-12-14 09:00", 30),
    ];
    const [first] = blocks.toSorted((a, b) => (a.id < b.id ? -1 : 1));
    expect(mirroredBlock(blocks)).toBe(first);
    expect(mirroredBlock(blocks.toReversed())).toBe(first);
  });

  test("is undefined without blocks", () => {
    expect(mirroredBlock([])).toBeUndefined();
  });
});

describe("taskBlockTotals", () => {
  test("counts confirmed work, not elapsed time", () => {
    // Worked two hours today, two more planned tomorrow.
    const blocks = [
      block("2026-12-13 09:00", 120, 120),
      block("2026-12-14 09:00", 120),
    ];
    expect(
      taskBlockTotals(blocks, at("2026-12-13T12:00[America/New_York]"))
    ).toEqual({
      needsConfirmingMinutes: 0,
      plannedAheadMinutes: 120,
      workedMinutes: 120,
    });
    // Tomorrow's block ended unconfirmed: it needs confirming, not worked.
    expect(
      taskBlockTotals(blocks, at("2026-12-14T11:00[America/New_York]"))
    ).toEqual({
      needsConfirmingMinutes: 120,
      plannedAheadMinutes: 0,
      workedMinutes: 120,
    });
  });

  test("counts a block under way as planned and 0 worked as confirmed", () => {
    const blocks = [
      block("2026-12-13 09:00", 60, 0),
      block("2026-12-13 11:00", 60),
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
    const blocks = [block("2026-12-13 23:00", 120)];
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
    const blocks = [block("2026-03-08 01:30", 90)];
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
    const blocks = [block("2026-11-01 00:30", 120)];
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

describe("needsConfirming", () => {
  // Completing a task with such a block asks whether to count it as worked.
  test("is an unconfirmed block that has ended", () => {
    const clock = at("2026-12-13T10:00[America/New_York]");
    expect(needsConfirming(block("2026-12-13 09:00", 60), clock)).toBe(true);
    expect(needsConfirming(block("2026-12-13 09:30", 60), clock)).toBe(false);
    expect(needsConfirming(block("2026-12-13 09:00", 60, 0), clock)).toBe(
      false
    );
  });
});
