import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";
import { dayId, dayIdRange } from "./series";

test("every day of a repeat gets an ID of its own, in the order of the days", () => {
  const newDaysId = "019b4000-0000-7000-8000-0123456789ab";
  const first = Temporal.PlainDate.from("2026-12-22");
  // The most days a repeat can have.
  const ids = Array.from({ length: 1000 }, (_, days) =>
    dayId(newDaysId, first.add({ days }))
  );
  expect(new Set(ids).size).toBe(1000);
  expect(ids.every((id) => z.uuidv7().safeParse(id).success)).toBe(true);
  const [lowest, highest] = dayIdRange(newDaysId);
  expect([lowest, ...ids, highest]).toEqual([lowest, ...ids, highest].sort());
});
