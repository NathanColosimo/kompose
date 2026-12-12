/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
  currentDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  chooseDayCountAtom,
  moveDayAtom,
  openDayFromWeekAtom,
  openedFromWeekAtom,
  turnPageAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "./calendar-navigation";
import { dashboardViewportWidthAtom } from "./sidebar";

const date = Temporal.PlainDate.from;

function storeShowing(count: number, viewportWidth: number) {
  const store = createStore();
  store.set(dashboardViewportWidthAtom, viewportWidth);
  store.set(currentDateAtom, date("2026-12-09"));
  store.set(visibleDaysCountAtom, count);
  return store;
}

describe("calendar navigation", () => {
  test("a page turns by the days shown when the window has room for fewer than chosen", () => {
    // 900px with the task panel open fits three day columns.
    const store = storeShowing(5, 900);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-12");
    store.set(turnPageAtom, -1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
  });

  test("the week runs Sunday to Saturday around the selected date, which stays selected", () => {
    const store = storeShowing(WEEK_DAYS, 1600);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-16");
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-13");
    // A day at a time is for counts that aren't the week.
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-16");
  });

  test("a narrow window shows the days that fit from the selected date, and the week when there's room", () => {
    const store = storeShowing(WEEK_DAYS, 900);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-10");
    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-06");
  });

  test("a day opened from the week offers the way back until another count is chosen", () => {
    const store = storeShowing(WEEK_DAYS, 1600);
    store.set(openDayFromWeekAtom, date("2026-12-11"));
    expect(store.get(visibleDaysAtom).map(String)).toEqual(["2026-12-11"]);
    expect(store.get(openedFromWeekAtom)).toBe(true);
    store.set(chooseDayCountAtom, WEEK_DAYS);
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-06");
    expect(store.get(openedFromWeekAtom)).toBe(false);
  });
});
