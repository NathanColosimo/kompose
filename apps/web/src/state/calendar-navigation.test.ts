import { expect, test } from "bun:test";
import {
  currentDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  calendarRangeAtom,
  calendarViewAtom,
  createEventRequestedAtom,
  moveCalendarAtom,
} from "./calendar-navigation";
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

test("a full week keeps the selected weekday when paging across years", () => {
  const store = createStore();
  store.set(currentDateAtom, Temporal.PlainDate.from("2026-12-31"));
  store.set(dashboardViewportWidthAtom, 1440);
  expect(store.get(calendarRangeAtom).start.toString()).toBe("2026-12-27");
  store.set(moveCalendarAtom, 1, true);
  store.set(moveCalendarAtom, 1);
  expect(store.get(currentDateAtom).toString()).toBe("2027-01-07");
  expect(store.get(calendarRangeAtom).end.toString()).toBe("2027-01-09");
});

test("Agenda ignores page keys and creation restores the chosen grid", () => {
  const store = createStore();
  store.set(calendarViewAtom, 3);
  store.set(calendarViewAtom, "Agenda");
  const start = store.get(currentDateAtom);
  store.set(moveCalendarAtom, 1);
  store.set(moveCalendarAtom, -1, true);
  expect(store.get(currentDateAtom)).toBe(start);
  store.set(createEventRequestedAtom, Date.now());
  expect(store.get(calendarViewAtom)).toBe(3);
});

test("Month advances past the 31st without skipping February", () => {
  const store = createStore();
  store.set(currentDateAtom, Temporal.PlainDate.from("2024-01-31"));
  store.set(calendarViewAtom, "Month");
  store.set(moveCalendarAtom, 1);
  expect(store.get(currentDateAtom).toPlainYearMonth().toString()).toBe(
    "2024-02"
  );
  store.set(moveCalendarAtom, 1, true);
  expect(store.get(currentDateAtom).toPlainYearMonth().toString()).toBe(
    "2024-02"
  );
});
