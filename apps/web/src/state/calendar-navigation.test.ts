import { expect, test } from "bun:test";
import {
  currentDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { calendarRangeAtom, moveCalendarAtom } from "./calendar-navigation";
import { dashboardViewportWidthAtom } from "./sidebar";

test("paging uses the days that fit without changing the chosen view", () => {
  const store = createStore();
  const date = Temporal.PlainDate.from("2026-12-31");
  store.set(currentDateAtom, date);
  store.set(dashboardViewportWidthAtom, 900);
  const { days, end } = store.get(calendarRangeAtom);
  expect(days.length).toBeLessThan(7);
  store.set(moveCalendarAtom, 1);
  expect(store.get(calendarRangeAtom).start.equals(end.add({ days: 1 }))).toBe(
    true
  );
  store.set(moveCalendarAtom, -1, true);
  expect(store.get(currentDateAtom).equals(end)).toBe(true);
  expect(store.get(visibleDaysCountAtom)).toBe(7);
});
