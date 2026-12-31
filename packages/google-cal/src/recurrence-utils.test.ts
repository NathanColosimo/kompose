import { expect, test } from "bun:test";
import {
  recurrenceAfterSplit,
  splitRecurrence,
  withDeletedDays,
} from "./recurrence-utils";

const newYork = (dateTime: string) => ({
  dateTime,
  timeZone: "America/New_York",
});

test("splitting an all-day series ends the old rule on the preceding calendar date", () => {
  const { ended } = splitRecurrence(
    ["RRULE:FREQ=DAILY"],
    { date: "2026-12-07" },
    new Date("2026-12-13")
  );
  expect(ended).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261212"]);
});

test("a timed split ends one second before the occurrence in UTC", () => {
  const { ended } = splitRecurrence(
    ["RRULE:FREQ=DAILY;COUNT=9"],
    newYork("2026-12-07T09:00:00-05:00"),
    new Date("2026-12-13T09:00:00-05:00")
  );
  expect(ended).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261213T135959Z"]);
});

test("a rule the library can't read is still split", () => {
  // UNTIL has to be in UTC, but a calendar can be imported without.
  const local = "RRULE:FREQ=DAILY;UNTIL=20261220T090000";
  const { ended, rest } = splitRecurrence(
    [local],
    newYork("2026-12-07T09:00:00-05:00"),
    new Date("2026-12-13T09:00:00-05:00")
  );
  expect(ended).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261213T135959Z"]);
  expect(recurrenceAfterSplit([local], rest)).toEqual([local]);
});

test("a split ends every rule that still has dates, wherever Google lists it", () => {
  const exdate = "EXDATE;TZID=America/New_York:20261207T090000";
  const mondays = "RRULE:FREQ=WEEKLY;BYDAY=MO";
  const fridays = "RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261205T000000Z";
  const thrice = "RRULE:FREQ=DAILY;COUNT=3";
  const recurrence = [exdate, fridays, mondays, thrice];
  const { ended, rest } = splitRecurrence(
    recurrence,
    newYork("2026-11-30T09:00:00-05:00"),
    new Date("2026-12-14T09:00:00-05:00")
  );
  expect(ended).toEqual([
    exdate,
    fridays,
    `${mondays};UNTIL=20261214T135959Z`,
    thrice,
  ]);
  expect(recurrenceAfterSplit(recurrence, rest)).toEqual([exdate, mondays]);
});

test("a new series from the third day keeps the days that are left", () => {
  const recurrence = ["EXDATE;VALUE=DATE:20260308", "RRULE:FREQ=DAILY;COUNT=6"];
  const left = ["EXDATE;VALUE=DATE:20260308", "RRULE:FREQ=DAILY;COUNT=4"];
  // The clocks change on March 8, so the third day is an hour earlier in UTC.
  const timed = splitRecurrence(
    recurrence,
    newYork("2026-03-07T09:00:00-05:00"),
    new Date("2026-03-09T09:00:00-04:00")
  );
  expect(recurrenceAfterSplit(recurrence, timed.rest)).toEqual(left);
  const allDay = splitRecurrence(
    recurrence,
    { date: "2026-03-07" },
    new Date("2026-03-09")
  );
  expect(recurrenceAfterSplit(recurrence, allDay.rest)).toEqual(left);
});

test("a repeat edited in the same save keeps what's left, unless its count changed", () => {
  const { rest } = splitRecurrence(
    ["RRULE:FREQ=DAILY;COUNT=6"],
    { date: "2026-03-07" },
    new Date("2026-03-09")
  );
  const everyOtherDay = "RRULE:FREQ=DAILY;INTERVAL=2;COUNT=";
  expect(recurrenceAfterSplit([`${everyOtherDay}6`], rest)).toEqual([
    `${everyOtherDay}4`,
  ]);
  expect(recurrenceAfterSplit([`${everyOtherDay}9`], rest)).toEqual([
    `${everyOtherDay}9`,
  ]);
});

test.each([
  // From Monday 23:30 to Tuesday 00:30, or to all of that Monday.
  ["FREQ=WEEKLY", newYork("2026-12-22T00:30:00-05:00"), "20270105T003000"],
  [
    "FREQ=WEEKLY;BYDAY=MO",
    newYork("2026-12-22T00:30:00-05:00"),
    "20270104T003000",
  ],
  ["FREQ=WEEKLY", { date: "2026-12-21" }, "20270104"],
])("%s from %j on leaves out %s", (rule, next, day) => {
  const lines = withDeletedDays(
    [rule],
    [{ originalStartTime: newYork("2027-01-04T23:30:00-05:00") }],
    newYork("2026-12-21T23:30:00-05:00"),
    next
  );
  expect(lines[1]?.split(":")[1]).toBe(day);
});
