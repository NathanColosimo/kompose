/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { slotTasks, trayTasks } from "./slot-tasks";

const TODAY = Temporal.PlainDate.from("2026-12-06");

function task(
  title: string,
  at: {
    due?: string;
    series?: string;
    start?: string;
    time?: string;
    updated?: string;
  } = {},
  status: "done" | "todo" = "todo"
) {
  return {
    dueDate: at.due ? Temporal.PlainDate.from(at.due) : null,
    id: title,
    seriesMasterId: at.series ?? null,
    startDate: at.start ? Temporal.PlainDate.from(at.start) : null,
    startTime: at.time ? Temporal.PlainTime.from(at.time) : null,
    status,
    title,
    updatedAt: Temporal.Instant.from(at.updated ?? "2026-12-01T00:00:00Z"),
  };
}

const titles = (tasks: { title: string }[]) => tasks.map((each) => each.title);

test("a slot takes tasks still to do that have no start time", () => {
  const offered = slotTasks(
    [
      task("timed", { start: "2026-12-06", time: "09:00" }),
      task("done", {}, "done"),
      task("loose"),
    ],
    TODAY
  );
  expect(titles(offered.inbox)).toEqual(["loose"]);
  expect(offered.due).toEqual([]);
  expect(offered.later).toEqual([]);
});

test("what is overdue or for today comes first, the longest waiting first", () => {
  const offered = slotTasks(
    [
      task("today", { start: "2026-12-06" }),
      task("due last week", { due: "2026-11-30" }),
      task("dated ahead, due sooner", {
        due: "2026-12-04",
        start: "2026-12-09",
      }),
      task("yesterday", { start: "2026-12-05" }),
    ],
    TODAY
  );
  expect(titles(offered.due)).toEqual([
    "due last week",
    "dated ahead, due sooner",
    "yesterday",
    "today",
  ]);
});

test("the Inbox is in its own order, and later days soonest first", () => {
  const offered = slotTasks(
    [
      task("old", { updated: "2026-11-01T00:00:00Z" }),
      task("new", { updated: "2026-12-05T00:00:00Z" }),
      task("due ahead", { due: "2026-12-20" }),
      task("next week", { start: "2026-12-14" }),
      task("tomorrow", { start: "2026-12-07" }),
    ],
    TODAY
  );
  expect(titles(offered.inbox)).toEqual(["new", "due ahead", "old"]);
  expect(titles(offered.later)).toEqual(["tomorrow", "next week"]);
});

test("the tray takes one task of each repeat, and a week past the last day shown", () => {
  const listed = trayTasks(
    [
      task("water, missed", { series: "water", start: "2026-12-03" }),
      task("water, late", { series: "water", start: "2026-12-05" }),
      task("water, tomorrow", { series: "water", start: "2026-12-07" }),
      task("meditate, Tuesday", { series: "meditate", start: "2026-12-08" }),
      task("meditate, tomorrow", { series: "meditate", start: "2026-12-07" }),
      task("once, day 7", { start: "2026-12-19" }),
      task("once, day 7 too", { start: "2026-12-19" }),
      task("once, day 8", { start: "2026-12-20" }),
      task("loose"),
    ],
    TODAY,
    Temporal.PlainDate.from("2026-12-12")
  );
  expect(titles(listed)).toEqual([
    "water, late",
    "loose",
    "meditate, tomorrow",
    "once, day 7",
    "once, day 7 too",
  ]);
});
