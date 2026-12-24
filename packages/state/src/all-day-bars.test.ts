/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { allDayLayout, allDayRowLabel } from "./all-day-bars";
import type { AllDayGoogleEvent, ByDay } from "./day-items";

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
  });
  expect(summary(layout)).toContain("trip@3+3 lane 1 <");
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
