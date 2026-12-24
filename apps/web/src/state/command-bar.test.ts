import { expect, test } from "bun:test";
import { commandBarItemOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { createCommandBarItemOpenRequest } from "@kompose/state/task-search-routing";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { selectLocalTask } from "@/components/command-bar/command-bar-search-tasks";
import { calendarViewAtom } from "./calendar-navigation";

test("opening a scheduled task from Settings navigates to its day on the calendar", () => {
  const store = createStore();
  store.set(calendarViewAtom, "month");
  const date = Temporal.PlainDate.from("2027-02-17");
  const request = createCommandBarItemOpenRequest({
    destination: { date, kind: "calendar" },
    itemKey: "scheduled",
  });
  const paths: string[] = [];
  selectLocalTask(store, request, "/dashboard/settings", (path) =>
    paths.push(path)
  );

  expect(paths).toEqual(["/dashboard"]);
  expect(store.get(currentDateAtom).equals(date)).toBe(true);
  expect(store.get(calendarViewAtom)).toBe("days");
  expect(store.get(commandBarItemOpenRequestAtom)).toEqual(request);
});
