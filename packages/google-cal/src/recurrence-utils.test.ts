import { expect, test } from "bun:test";
import {
  recurrenceFromOccurrence,
  truncateRecurrenceForFollowing,
} from "./recurrence-utils";

test("splitting an all-day series ends the old rule on the preceding calendar date", () => {
  expect(
    truncateRecurrenceForFollowing(
      ["RRULE:FREQ=DAILY"],
      new Date("2026-12-13"),
      true
    )
  ).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261212"]);
});

test("a timed split ends one second before the occurrence in UTC", () => {
  expect(
    truncateRecurrenceForFollowing(
      ["RRULE:FREQ=DAILY;COUNT=4"],
      new Date("2026-12-13T09:00:00-05:00"),
      false
    )
  ).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261213T135959Z"]);
});

test("a split ends every rule of the series, wherever Google lists it", () => {
  const exdate = "EXDATE;TZID=America/New_York:20261207T090000";
  expect(
    truncateRecurrenceForFollowing(
      [exdate, "RRULE:FREQ=WEEKLY;BYDAY=MO", "RRULE:FREQ=WEEKLY;BYDAY=FR"],
      new Date("2026-12-14T09:00:00-05:00"),
      false
    )
  ).toEqual([
    exdate,
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261214T135959Z",
    "RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261214T135959Z",
  ]);
});

test("a new series from the third day keeps the days that are left", () => {
  const exdate = "EXDATE;VALUE=DATE:20260308";
  const until = "RRULE:FREQ=MONTHLY;UNTIL=20260607";
  const recurrence = [exdate, "RRULE:FREQ=DAILY;COUNT=6", until];
  const rest = [exdate, "RRULE:FREQ=DAILY;COUNT=4", until];
  // The clocks change on March 8, so the third day is an hour earlier in UTC.
  expect(
    recurrenceFromOccurrence(
      recurrence,
      {
        dateTime: "2026-03-07T09:00:00-05:00",
        timeZone: "America/New_York",
      },
      new Date("2026-03-09T09:00:00-04:00")
    )
  ).toEqual(rest);
  expect(
    recurrenceFromOccurrence(
      recurrence,
      { date: "2026-03-07" },
      new Date("2026-03-09")
    )
  ).toEqual(rest);
});
