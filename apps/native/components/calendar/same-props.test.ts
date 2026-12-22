/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ItemsByDay } from "@kompose/state/day-items";
import { sameWeek } from "./same-props";

/** One task a day, its list made anew as each grouping makes it. */
function week(tasks: Record<string, object>) {
  const byDay = Object.entries(tasks).map(([day, task]) => [day, [task]]);
  return {
    items: { tasks: new Map(byDay as never) } as unknown as ItemsByDay,
    weekKey: "2026-12-20",
  };
}

test("a week is drawn again when an item on one of its days changes", () => {
  const last = { title: "On its last day" };
  const after = { title: "The day after" };
  const drawn = week({ "2026-12-26": last, "2026-12-27": after });
  expect(sameWeek(drawn, week({ "2026-12-26": last, "2026-12-27": {} }))).toBe(
    true
  );
  expect(sameWeek(drawn, week({ "2026-12-26": {}, "2026-12-27": after }))).toBe(
    false
  );
});
