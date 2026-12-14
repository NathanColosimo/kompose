import { expect, test } from "bun:test";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { createCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { calendarViewAtom } from "./calendar-navigation";
import { applyCommandBarTaskOpenRequestAtom } from "./command-bar";

test("opening a scheduled task from Settings navigates to its day on the calendar", () => {
  const store = createStore();
  store.set(calendarViewAtom, "month");
  const date = Temporal.PlainDate.from("2027-02-17");
  const request = createCommandBarTaskOpenRequest({
    destination: { date, kind: "calendar" },
    taskId: "scheduled",
  });
  const paths: string[] = [];
  store.set(
    applyCommandBarTaskOpenRequestAtom,
    request,
    { pathname: "/dashboard/settings" },
    (path) => paths.push(path)
  );

  expect(paths).toEqual(["/dashboard"]);
  expect(store.get(currentDateAtom).equals(date)).toBe(true);
  expect(store.get(calendarViewAtom)).toBe("days");
  expect(store.get(commandBarTaskOpenRequestAtom)).toEqual(request);
});
