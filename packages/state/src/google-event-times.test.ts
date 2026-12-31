import { expect, test } from "bun:test";
import { eventSaveBlockedReason, withEditedTime } from "./google-event-times";

test("an edited time replaces the source's date form, keeping its zone", () => {
  const timed = {
    dateTime: "2026-11-10T09:00:00-05:00",
    timeZone: "America/New_York",
  };
  expect(withEditedTime(timed, { date: "2026-11-10" })).toEqual({
    date: "2026-11-10",
    timeZone: "America/New_York",
  });
  expect(
    withEditedTime(
      { date: "2026-11-10" },
      {
        dateTime: "2026-11-10T14:00:00.000Z",
      }
    )
  ).toEqual({ dateTime: "2026-11-10T14:00:00.000Z" });
});

const NEW_YORK = "America/New_York";
const REVERSED = "Ends before it starts.";
const REPEAT_ENDS_EARLY =
  "Choose a repeat end date on or after the start date.";

function timedEvent(start: string, end: string, recurrence?: string[]) {
  return {
    end: { dateTime: end },
    recurrence,
    start: { dateTime: start },
  };
}
const allDayEvent = (start: string, end: string, recurrence?: string[]) => ({
  end: { date: end },
  recurrence,
  start: { date: start },
});

test.each([
  {
    event: timedEvent("2026-06-10T09:00:00-04:00", "2026-06-10T10:00:00-04:00"),
    name: "an hour",
    reason: null,
  },
  {
    event: timedEvent("2026-06-10T09:00:00-04:00", "2026-06-10T09:00:00-04:00"),
    name: "a start and end at the same moment",
    reason: null,
  },
  {
    event: timedEvent("2026-06-10T09:00:00-04:00", "2026-06-10T08:45:00-04:00"),
    name: "an end 15 minutes early",
    reason: REVERSED,
  },
  {
    // The end is the day after the last one.
    event: allDayEvent("2026-06-10", "2026-06-11"),
    name: "one whole day",
    reason: null,
  },
  {
    event: allDayEvent("2026-06-10", "2026-06-10"),
    name: "all day to the day before",
    reason: REVERSED,
  },
  {
    event: timedEvent("2026-11-01T01:45:00-04:00", "2026-11-01T01:15:00-05:00"),
    name: "1:45 to 1:15, half an hour as the clocks go back",
    reason: null,
  },
  {
    event: timedEvent("2026-11-01T01:15:00-05:00", "2026-11-01T01:45:00-04:00"),
    name: "1:15 the second time to 1:45 the first",
    reason: REVERSED,
  },
  {
    // The clocks skip from 2 to 3, so 2:30 is 3:30.
    event: timedEvent("2026-03-08T03:30:00-04:00", "2026-03-08T03:00:00-04:00"),
    name: "2:30 to 3:00 as the clocks go forward",
    reason: REVERSED,
  },
])("an event can be saved unless it ends early: $name", ({ event, reason }) => {
  expect(eventSaveBlockedReason(event, NEW_YORK)).toBe(reason);
});

test.each([
  { reason: REPEAT_ENDS_EARLY, until: "the day before", utc: "20260610" },
  { reason: null, until: "the start day", utc: "20260611" },
  { reason: null, until: "the day after", utc: "20260612" },
])("a repeat can't end before the start: $until", ({ reason, utc }) => {
  // The end of June 9, 10 and 11 in New York, for an event at 9 PM on June 10.
  const rule = `RRULE:FREQ=DAILY;UNTIL=${utc}T035959Z`;
  expect(
    eventSaveBlockedReason(
      timedEvent("2026-06-11T01:00:00Z", "2026-06-11T02:00:00Z", [
        "EXDATE;VALUE=DATE:20260612",
        rule,
      ]),
      NEW_YORK
    )
  ).toBe(reason);
});

test("an all-day repeat can end on the day it starts", () => {
  const daily = (until: string) => [`RRULE:FREQ=DAILY;UNTIL=${until}`];
  expect(
    eventSaveBlockedReason(
      allDayEvent("2026-06-10", "2026-06-11", daily("20260610")),
      NEW_YORK
    )
  ).toBeNull();
  expect(
    eventSaveBlockedReason(
      allDayEvent("2026-06-10", "2026-06-11", daily("20260609")),
      NEW_YORK
    )
  ).toBe(REPEAT_ENDS_EARLY);
});
