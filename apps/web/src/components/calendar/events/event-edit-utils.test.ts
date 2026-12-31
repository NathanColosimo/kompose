/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { eventSaveDisabledScopes } from "@kompose/state/recurrence-scope-options";
import { Temporal } from "temporal-polyfill";
import {
  buildTemporalPayload,
  eventForScope,
  formBlockedReason,
  moveEventFormStart,
  saveFacts,
} from "./event-edit-utils";

const zone = "America/New_York";
const at = (dateTime: string) => ({ dateTime, timeZone: zone });

// Mondays 10:00-10:30; this one was rescheduled to Tue 11:00-12:00, and
// renamed and given its own guest on its own.
const occurrence: GoogleEvent = {
  attendees: [{ email: "guest@example.com" }],
  colorId: "5",
  end: at("2026-11-10T12:00:00-05:00"),
  id: "sync_20261109T150000Z",
  location: "Offsite",
  originalStartTime: at("2026-11-09T10:00:00-05:00"),
  recurringEventId: "sync",
  extendedProperties: { private: { agenda: "offsite" } },
  start: at("2026-11-10T11:00:00-05:00"),
  summary: "Sync (offsite)",
};

// An occurrence on its own slot, as loaded.
const onSlot: GoogleEvent = {
  end: at("2026-11-16T10:30:00-05:00"),
  id: "sync_20261116T150000Z",
  originalStartTime: at("2026-11-16T10:00:00-05:00"),
  recurringEventId: "sync",
  start: at("2026-11-16T10:00:00-05:00"),
  summary: "Weekly sync",
};
const forScope = (
  edited: GoogleEvent,
  scope: "all" | "following" | "this",
  opened = occurrence
) => eventForScope({ edited, occurrence: opened, scope });

describe("eventForScope", () => {
  test("one occurrence gets the whole edit, as loaded", () => {
    const edited = { ...occurrence, summary: "Planning" };
    expect(forScope(edited, "this")).toBe(edited);
  });

  test("the series gets the times as they are, and nothing left alone", () => {
    for (const scope of ["all", "following"] as const) {
      expect(forScope({ ...occurrence }, scope)).toEqual({
        end: occurrence.end,
        id: occurrence.id,
        start: occurrence.start,
      });
    }
  });

  test("the series gets the fields the user changed, a cleared one empty", () => {
    const sent = forScope(
      { ...occurrence, colorId: undefined, location: "", summary: "Planning" },
      "all"
    );
    expect(sent.summary).toBe("Planning");
    expect(sent.location).toBe("");
    // Back to the calendar's color, for the series too.
    expect(sent.colorId).toBe("");
    expect(sent.attendees).toBeUndefined();
    expect(sent.extendedProperties).toBeUndefined();
  });

  test("a field empty where the occurrence had none isn't sent", () => {
    // The form writes "" for a field it shows empty.
    const sent = forScope(
      { ...onSlot, description: "", location: "" },
      "all",
      onSlot
    );
    // Undefined, which the request leaves out.
    expect(sent.description).toBeUndefined();
    expect(sent.location).toBeUndefined();
  });

  test("a repeat only when the user changed it", () => {
    // Unchanged, on its own day: the series keeps its rule.
    expect("recurrence" in forScope({ ...onSlot }, "all", onSlot)).toBe(false);
    // A new time on its own day: still no rule.
    const later = {
      ...onSlot,
      end: at("2026-11-16T11:30:00-05:00"),
      start: at("2026-11-16T11:00:00-05:00"),
    };
    expect("recurrence" in forScope(later, "following", onSlot)).toBe(false);
    // The user's own repeat goes as it is.
    const own = ["RRULE:FREQ=WEEKLY;BYDAY=MO,TH"];
    expect(
      forScope({ ...onSlot, recurrence: own }, "following", onSlot).recurrence
    ).toBe(own);
    // Moving to Tuesday leaves the repeat alone.
    const tuesday = {
      ...onSlot,
      end: at("2026-11-17T10:30:00-05:00"),
      start: at("2026-11-17T10:00:00-05:00"),
    };
    expect(forScope(tuesday, "following", onSlot).recurrence).toBeUndefined();
  });
});

describe("saveFacts", () => {
  test("a time change on the same day leaves all scopes available", () => {
    const facts = saveFacts({
      edited: { start: at("2026-11-16T11:00:00-05:00") },
      event: onSlot,
      timeZone: zone,
    });
    expect(
      eventSaveDisabledScopes({
        ...facts,
        calendarMoved: false,
        othersMeeting: false,
        patternChanged: false,
        seriesRuleLoaded: true,
      })
    ).toEqual({});
  });
  test("a day move disables Entire series", () => {
    const facts = saveFacts({
      edited: { start: at("2026-11-17T10:00:00-05:00") },
      event: onSlot,
      timeZone: zone,
    });
    expect(
      eventSaveDisabledScopes({
        ...facts,
        calendarMoved: false,
        othersMeeting: false,
        patternChanged: false,
        seriesRuleLoaded: true,
      })
    ).toEqual({ all: true });
  });
});

test("a start move keeps the repeated-hour offset through another move and saving", () => {
  const values = {
    allDay: false,
    startDate: new Date(2026, 9, 31),
    startTime: "00:00",
    endDate: new Date(2026, 9, 31),
    endTime: "02:00",
  };
  const moved = moveEventFormStart(
    values,
    { date: Temporal.PlainDate.from("2026-11-01") },
    zone
  );
  const payload = buildTemporalPayload(moved, zone);
  expect(payload?.start.dateTime).toBe("2026-11-01T04:00:00.000Z");
  expect(payload?.end.dateTime).toBe("2026-11-01T06:00:00.000Z");
  const again = moveEventFormStart(
    moved,
    { time: Temporal.PlainTime.from("00:30") },
    zone
  );
  const savedAgain = buildTemporalPayload(again, zone);
  expect(savedAgain?.end.dateTime).toBe("2026-11-01T06:30:00.000Z");
  const editedEnd = buildTemporalPayload({ ...moved, endTime: "02:00" }, zone);
  expect(editedEnd?.end.dateTime).toBe("2026-11-01T07:00:00.000Z");
});

test("the form says why its times can't be saved", () => {
  const repeat = ["RRULE:FREQ=DAILY;UNTIL=20260613T035959Z"];
  const values = {
    allDay: false,
    description: "",
    endDate: new Date(2026, 5, 15),
    endTime: "10:00",
    location: "",
    recurrence: repeat,
    selectedAccountId: "account",
    selectedCalendarId: "calendar",
    startDate: new Date(2026, 5, 15),
    startTime: "09:00",
    summary: "Standup",
  };
  // A new event, or one that didn't repeat, moved past its repeat's end.
  expect(formBlockedReason(values, [], zone)).toBe(
    "Choose a repeat end date on or after the start date."
  );
  // An occurrence moved past the end of its series: its repeat isn't sent.
  expect(formBlockedReason(values, repeat, zone)).toBeNull();
  // Picked by day, so nothing moves the end along.
  expect(
    formBlockedReason(
      { ...values, allDay: true, endDate: new Date(2026, 5, 14) },
      repeat,
      zone
    )
  ).toBe("Ends before it starts.");
});
