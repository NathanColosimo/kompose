import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { mayTouchDays } from "./use-day-items";

test("a task shows on a day it has a block, whichever block its row copies", () => {
  const date = (iso: string) => Temporal.PlainDate.from(iso);
  const block = (id: string, day: string, done: boolean) => ({
    durationMinutes: 60,
    id,
    startDate: date(day),
    startTime: Temporal.PlainTime.from("09:00"),
    done,
  });
  // Monday's block is worked, so the row copies Tuesday's.
  const task = {
    blocks: [
      block("mon", "2026-12-14", true),
      block("tue", "2026-12-15", false),
    ],
    durationMinutes: 60,
    startDate: date("2026-12-15"),
    startTime: Temporal.PlainTime.from("09:00"),
  };
  const monday = date("2026-12-14");
  expect(mayTouchDays(task, monday, monday)).toBe(true);
  // It allows a day after each block for a clock change.
  const thursday = date("2026-12-17");
  expect(mayTouchDays(task, thursday, thursday)).toBe(false);
});
