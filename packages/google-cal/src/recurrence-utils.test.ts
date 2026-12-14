import { expect, test } from "bun:test";
import { truncateRecurrenceForFollowing } from "./recurrence-utils";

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
