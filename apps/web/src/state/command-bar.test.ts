import { expect, test } from "bun:test";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { calendarViewAtom } from "./calendar-navigation";
import { openPickAtom, pickedEventAtom } from "./command-bar";

test("a scheduled task or an event picked in Month opens on its day in the hours", () => {
  const store = createStore();
  const task = {
    date: "2027-02-17",
    requestId: "request",
    target: "calendar",
    taskId: "scheduled",
  } as const;
  store.set(calendarViewAtom, "month");
  store.set(openPickAtom, task);
  expect(store.get(currentDateAtom).toString()).toBe("2027-02-17");
  expect(store.get(calendarViewAtom)).toBe("days");
  expect(store.get(commandBarTaskOpenRequestAtom)).toEqual(task);

  const at = (time: string) =>
    new Date(
      Temporal.PlainDateTime.from(time).toZonedDateTime(
        Temporal.Now.timeZoneId()
      ).epochMilliseconds
    );
  const event = {
    accountId: "account",
    calendarId: "calendar",
    end: at("2027-03-05T00:30"),
    event: {
      end: { dateTime: "2027-03-05T00:30:00Z" },
      id: "event",
      start: { dateTime: "2027-03-04T23:30:00Z" },
    },
    readOnlyReason: null,
    start: at("2027-03-04T23:30"),
  };
  store.set(calendarViewAtom, "month");
  store.set(openPickAtom, { event });
  expect(store.get(currentDateAtom).toString()).toBe("2027-03-04");
  expect(store.get(calendarViewAtom)).toBe("days");
  expect(store.get(pickedEventAtom)).toMatchObject(event);
});
