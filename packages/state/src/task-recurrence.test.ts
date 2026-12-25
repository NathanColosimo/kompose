import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { repeatError } from "./task-recurrence";

test("a repeat too long to save says so, unless the task already has it", () => {
  const startDate = Temporal.PlainDate.from("2026-12-22");
  const daily = { freq: "DAILY", interval: 1 } as const;
  const until2030 = { ...daily, until: "2030-12-22" };
  expect(repeatError({ recurrence: until2030, startDate })).toContain(
    "more than 1000 times"
  );
  // Saved before there was a limit: its title can still be changed.
  expect(repeatError({ recurrence: until2030, startDate }, until2030)).toBe(
    null
  );
  expect(repeatError({ recurrence: daily, startDate })).toBe(null);
});
