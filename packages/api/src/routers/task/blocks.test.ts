import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { mirroredBlock } from "./blocks";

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
});
