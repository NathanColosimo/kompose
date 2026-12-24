/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { allDayLayout, allDayRowHides, allDayRowLabel } from "./all-day-bars";
import type {
  AllDayGoogleEvent,
  AllDayItem,
  AllDayTask,
  ByDay,
} from "./day-items";

const FIRST = Temporal.PlainDate.from("2026-12-02");

/** `days` drawn days from `FIRST` at slot 0. */
function stripDays(days: number) {
  return Array.from({ length: days }, (_, slot) => {
    const date = FIRST.add({ days: slot });
    return { date, key: date.toString(), slot };
  });
}

/** All-day events by day: each `[id, first day, days]`, days counted from `FIRST`. */
function events(...list: [string, number, number][]) {
  const byDay: ByDay<AllDayGoogleEvent> = new Map();
  for (const [id, first, days] of list) {
    const date = FIRST.add({ days: first });
    for (let day = first; day < first + days; day += 1) {
      const key = FIRST.add({ days: day }).toString();
      byDay.set(key, [
        ...(byDay.get(key) ?? []),
        {
          date,
          source: {
            accessRole: null,
            accountId: "account",
            calendarBackgroundColor: null,
            calendarColorId: null,
            calendarForegroundColor: null,
            calendarId: "calendar",
            event: { end: {}, id, start: {} },
          },
        },
      ]);
    }
  }
  return byDay;
}

/** The layout of `days` drawn days, three to a page, with these events. */
function layoutOf(days: number, ...list: [string, number, number][]) {
  return allDayLayout({
    byDay: events(...list),
    count: 3,
    days: stripDays(days),
    firstSlot: 0,
    today: "",
  });
}

/**
 * Three pages of `count` days, as the phone draws them, with these events and
 * with `tasks` on the first day of the middle page, which `isToday` or isn't.
 */
function layoutWithTasks(
  count: number,
  list: [string, number, number][],
  tasks: Record<string, "done" | "todo">,
  isToday = true,
  isOpen = false
) {
  const date = FIRST.add({ days: count });
  const byDay: ByDay<AllDayItem> = new Map(events(...list));
  byDay.set(date.toString(), [
    ...(byDay.get(date.toString()) ?? []),
    ...Object.entries(tasks).map(
      ([id, status]) => ({ date, task: { id, status } }) as AllDayTask
    ),
  ]);
  return allDayLayout({
    byDay,
    count,
    days: stripDays(3 * count),
    firstSlot: 0,
    isOpen,
    today: (isToday ? date : FIRST).toString(),
  });
}

function summary(layout: ReturnType<typeof allDayLayout>) {
  return layout.bars.map(
    ({ continuesAfter, continuesBefore, days, item, lane, slot }) =>
      `${"task" in item ? item.task.id : item.source.event.id}@${slot}+${days} lane ${lane}${continuesBefore ? " <" : ""}${continuesAfter ? " >" : ""}`
  );
}

test("an event over several days is one bar on its page", () => {
  const layout = layoutOf(3, ["trip", 1, 2], ["birthday", 0, 1]);
  expect(summary(layout)).toEqual(["birthday@0+1 lane 0", "trip@1+2 lane 0"]);
  expect(layout.rows).toEqual({ 0: 1, 1: 1, 2: 1 });
});

test("an event that runs past a page has a bar on each page", () => {
  const layout = layoutOf(6, ["trip", 1, 3]);
  expect(summary(layout)).toEqual(["trip@1+2 lane 0 >", "trip@3+1 lane 0 <"]);
});

test("a bar takes the first row free on all of its days", () => {
  const layout = layoutOf(3, ["a", 0, 2], ["b", 1, 2], ["c", 2, 1]);
  expect(summary(layout)).toEqual([
    "a@0+2 lane 0",
    "b@1+2 lane 1",
    "c@2+1 lane 0",
  ]);
  // The last day has two events, and needs both rows.
  expect(layout.rows).toEqual({ 0: 1, 1: 2, 2: 2 });
});

test("an event that goes on past the page comes before a one-day event", () => {
  const layout = layoutOf(3, ["rent", 2, 1], ["visit", 2, 4]);
  expect(summary(layout)).toEqual(["visit@2+1 lane 0 >", "rent@2+1 lane 1"]);
});

test("events past the second row are counted, on each of their days", () => {
  const layout = layoutOf(
    3,
    ["a", 0, 1],
    ["b", 0, 1],
    ["c", 0, 2],
    ["d", 0, 1]
  );
  expect(layout.hidden).toEqual({ 0: 2, 1: 0, 2: 0 });
  // The event over two days is the first, and so is shown.
  expect(layout.rows).toEqual({ 0: 3, 1: 1, 2: 0 });
});

test("one event too many gets the row its count would have", () => {
  const layout = layoutOf(3, ["a", 0, 1], ["b", 0, 1], ["c", 0, 1]);
  expect(summary(layout)).toContain("c@0+1 lane 2");
  expect(layout.hidden).toEqual({ 0: 0, 1: 0, 2: 0 });
});

test("an event is counted only on its days that have no row free", () => {
  const before = layoutOf(
    3,
    ["a", 0, 3],
    ["b", 0, 3],
    ["c", 0, 2],
    ["d", 1, 1]
  );
  expect(summary(before)).toContain("c@0+1 lane 2 >");
  expect(before.hidden).toEqual({ 0: 0, 1: 2, 2: 0 });

  const after = layoutOf(3, ["a", 0, 2], ["b", 0, 2], ["c", 1, 2], ["d", 1, 1]);
  expect(summary(after)).toContain("c@2+1 lane 0 <");
  expect(after.hidden).toEqual({ 0: 0, 1: 2, 2: 0 });
  expect(after.rows).toEqual({ 0: 2, 1: 3, 2: 1 });
});

test("the days an event has left stay one bar where a row has them all free", () => {
  // After the four, the first row is free for two days and the second for three.
  const layout = allDayLayout({
    byDay: events(
      ["a", 0, 3],
      ["b", 0, 3],
      ["c", 0, 3],
      ["d", 0, 3],
      ["trip", 1, 5],
      ["e", 5, 1]
    ),
    count: 7,
    days: stripDays(7),
    firstSlot: 0,
    today: "",
  });
  expect(summary(layout)).toContain("trip@3+3 lane 1 <");
});

// The days to a page on the phone; the web has the same.
test.each([1, 2, 3, 7])(
  "with %i days shown, today's first open task has a row beside two events",
  (count) => {
    const list: [string, number, number][] = [
      ["offsite", 0, 3 * count],
      ["holiday", count, 1],
    ];
    const tasks = { errand: "todo", report: "todo" } as const;
    const today = layoutWithTasks(count, list, tasks);
    const shown = summary(today);
    expect(shown).toContain(`offsite@${count}+${count} lane 0 < >`);
    expect(shown).toContain(`errand@${count}+1 lane 1`);
    expect(today.hidden[count]).toBe(2);

    // On another day the events keep both, and the counts are the same.
    const another = layoutWithTasks(count, list, tasks, false);
    expect(summary(another)).toContain(`holiday@${count}+1 lane 1`);
    expect(another.hidden).toEqual(today.hidden);
    expect(another.rows).toEqual(today.rows);

    // Opening the row moves none of them.
    const open = summary(layoutWithTasks(count, list, tasks, true, true));
    expect(open).toEqual(expect.arrayContaining(shown));
    expect(open).toContain(`holiday@${count}+1 lane 2`);
  }
);

test("today's second event keeps its row if it has other days or no task is open", () => {
  const longer = layoutWithTasks(
    3,
    [
      ["offsite", 0, 9],
      ["trip", 3, 2],
    ],
    { errand: "todo", report: "todo" }
  );
  expect(summary(longer)).toContain("trip@3+2 lane 1");

  const allDone = layoutWithTasks(
    3,
    [
      ["birthday", 3, 1],
      ["holiday", 3, 1],
    ],
    { errand: "done", report: "done" }
  );
  expect(summary(allDone)).toContain("holiday@3+1 lane 1");
});

test("an open row shows every item, which a closed one counts", () => {
  const byDay = events(
    ["trip", 0, 3],
    ["holiday", 1, 1],
    ["birthday", 1, 1],
    ["fair", 1, 1],
    ["concert", 2, 1]
  );
  const days = stripDays(3);
  const strip = { byDay, count: 3, days, firstSlot: 0, today: "" };
  expect(allDayLayout(strip).hidden).toEqual({ 0: 0, 1: 2, 2: 0 });
  const open = allDayLayout({ ...strip, isOpen: true });
  expect(open.hidden).toEqual({ 0: 0, 1: 0, 2: 0 });
  expect(summary(open)).toEqual([
    "trip@0+3 lane 0",
    "holiday@1+1 lane 1",
    "birthday@1+1 lane 2",
    "fair@1+1 lane 3",
    "concert@2+1 lane 1",
  ]);
  const items = { allDay: byDay, allDayTasks: new Map() };
  const keys = days.map(({ key }) => key);
  expect(allDayRowHides(keys, items)).toBe(true);
  expect(allDayRowHides(keys.slice(2), items)).toBe(false);
});

test("the row's label names tasks only on days that show them", () => {
  const items = {
    allDay: new Map([["Mon", []]]),
    allDayTasks: new Map([["Tue", []]]),
  };
  expect(allDayRowLabel(["Mon"], items)).toBe("All day");
  expect(allDayRowLabel(["Tue"], items)).toBe("Tasks");
  expect(allDayRowLabel(["Mon", "Tue"], items)).toBe("All day\n+ tasks");
});
