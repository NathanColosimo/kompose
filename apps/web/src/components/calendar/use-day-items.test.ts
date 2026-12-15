import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { mayTouchDays } from "./use-day-items";

test("a split task shows on a day it has a block, whichever block its row mirrors", () => {
  const date = Temporal.PlainDate.from;
  const block = (id: string, day: string, workedMinutes: number | null) => ({
    durationMinutes: 60,
    id,
    startDate: date(day),
    startTime: Temporal.PlainTime.from("09:00"),
    workedMinutes,
  });
  // Monday's block is worked, so the row mirrors Tuesday's.
  const task = {
    blocks: [block("mon", "2026-12-14", 60), block("tue", "2026-12-15", null)],
    durationMinutes: 60,
    startDate: date("2026-12-15"),
    startTime: Temporal.PlainTime.from("09:00"),
  } as Pick<
    TaskSelectDecoded,
    "blocks" | "durationMinutes" | "startDate" | "startTime"
  > as TaskSelectDecoded;
  const monday = date("2026-12-14");
  expect(mayTouchDays(task, monday, monday)).toBe(true);
  // It allows a day after each block for a clock change.
  const thursday = date("2026-12-17");
  expect(mayTouchDays(task, thursday, thursday)).toBe(false);
});
