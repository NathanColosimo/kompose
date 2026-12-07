/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { allDayLayout } from "./all-day-bars";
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

function summary(layout: ReturnType<typeof allDayLayout>) {
  return layout.bars.map(
    ({ continuesAfter, continuesBefore, days, item, lane, slot }) =>
      `${"task" in item ? item.task.id : item.source.event.id}@${slot}+${days} lane ${lane}${continuesBefore ? " <" : ""}${continuesAfter ? " >" : ""}`
  );
}

test("an event over several days is one bar on its page", () => {
  const layout = allDayLayout({
    byDay: events(["trip", 1, 2], ["birthday", 0, 1]),
    count: 3,
    days: stripDays(3),
    firstSlot: 0,
  });
  expect(summary(layout)).toEqual(["birthday@0+1 lane 0", "trip@1+2 lane 0"]);
  expect(layout.rows).toEqual({ 0: 1, 1: 1, 2: 1 });
});

test("an event that runs past a page has a bar on each page", () => {
  const layout = allDayLayout({
    byDay: events(["trip", 1, 3]),
    count: 3,
    days: stripDays(6),
    firstSlot: 0,
  });
  expect(summary(layout)).toEqual(["trip@1+2 lane 0 >", "trip@3+1 lane 0 <"]);
});

test("a bar takes the first row free on all of its days", () => {
  const layout = allDayLayout({
    byDay: events(["a", 0, 2], ["b", 1, 2], ["c", 2, 1]),
    count: 3,
    days: stripDays(3),
    firstSlot: 0,
  });
  expect(summary(layout)).toEqual([
    "a@0+2 lane 0",
    "b@1+2 lane 1",
    "c@2+1 lane 0",
  ]);
  // The last day has two events, and needs both rows.
  expect(layout.rows).toEqual({ 0: 1, 1: 2, 2: 2 });
});

test("an event that goes on past the page comes before a one-day event", () => {
  const layout = allDayLayout({
    byDay: events(["rent", 2, 1], ["visit", 2, 4]),
    count: 3,
    days: stripDays(3),
    firstSlot: 0,
  });
  expect(summary(layout)).toEqual(["visit@2+1 lane 0 >", "rent@2+1 lane 1"]);
});

test("events past the second row are counted, on each of their days", () => {
  const layout = allDayLayout({
    byDay: events(["a", 0, 1], ["b", 0, 1], ["c", 0, 2], ["d", 0, 1]),
    count: 3,
    days: stripDays(3),
    firstSlot: 0,
  });
  expect(layout.hidden).toEqual({ 0: 2, 1: 0, 2: 0 });
  // The event over two days is the first, and so is shown.
  expect(layout.rows).toEqual({ 0: 4, 1: 1, 2: 0 });
});
