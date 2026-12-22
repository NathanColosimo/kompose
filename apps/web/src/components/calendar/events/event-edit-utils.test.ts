/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { eventSaveDisabledScopes } from "@kompose/state/recurrence-scope-options";
import { Temporal } from "temporal-polyfill";
import type { EventFormValues } from "./event-edit-utils";
import {
  buildTemporalPayload,
  fieldsToFollow,
  moveEventFormStart,
  saveFacts,
} from "./event-edit-utils";

const zone = "America/New_York";
const at = (dateTime: string) => ({ dateTime, timeZone: zone });

// An occurrence on its own slot, as loaded.
const onSlot: GoogleEvent = {
  end: at("2026-11-16T10:30:00-05:00"),
  id: "sync_20261116T150000Z",
  originalStartTime: at("2026-11-16T10:00:00-05:00"),
  recurringEventId: "sync",
  start: at("2026-11-16T10:00:00-05:00"),
  summary: "Weekly sync",
};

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
  const payload = buildTemporalPayload(
    moved,
    (start, end) => ({ start, end }),
    { timeZone: zone }
  );
  expect(payload?.startPayload.dateTime).toBe("2026-11-01T04:00:00.000Z");
  expect(payload?.endPayload.dateTime).toBe("2026-11-01T06:00:00.000Z");
  const again = moveEventFormStart(
    moved,
    { time: Temporal.PlainTime.from("00:30") },
    zone
  );
  const savedAgain = buildTemporalPayload(
    again,
    (start, end) => ({ start, end }),
    { timeZone: zone }
  );
  expect(savedAgain?.endPayload.dateTime).toBe("2026-11-01T06:30:00.000Z");
  const editedEnd = buildTemporalPayload(
    { ...moved, endTime: "02:00" },
    (start, end) => ({ start, end }),
    { timeZone: zone }
  );
  expect(editedEnd?.endPayload.dateTime).toBe("2026-11-01T07:00:00.000Z");
});

describe("an event that changes elsewhere while its editor is open", () => {
  const opened: EventFormValues = {
    allDay: false,
    description: "Agenda",
    endDate: new Date(2026, 11, 14, 9, 30),
    endTime: "09:30",
    location: "",
    recurrence: [],
    selectedAccountId: "account",
    selectedCalendarId: "work",
    startDate: new Date(2026, 11, 14, 9),
    startTime: "09:00",
    summary: "Standup",
  };
  const moved = { ...opened, endTime: "15:30", startTime: "15:00" };
  const time = ["allDay", "startDate", "startTime", "endDate", "endTime"];
  const follows = (
    edits: Partial<EventFormValues>,
    now: EventFormValues,
    isOwnTime = false
  ) => fieldsToFollow({ ...opened, ...edits }, opened, now, isOwnTime);

  test("shows its new time and title where nothing was typed", () => {
    expect(follows({}, moved)).toEqual(expect.arrayContaining(time));
    const renamed = { ...opened, summary: "Planning" };
    expect(follows({}, renamed)).toEqual(["summary"]);
    expect(follows({ description: "Bring a laptop" }, renamed)).toEqual([
      "summary",
    ]);
  });

  test("keeps what was typed, and a typed end keeps its start", () => {
    expect(follows({ endTime: "10:00" }, moved)).toEqual([]);
    const renamed = { ...opened, summary: "Planning" };
    expect(follows({ summary: "Sync" }, renamed)).toEqual([]);
  });

  test("a time put back wasn't typed", () => {
    // The day picker gives midnight, for the same day.
    const startDate = new Date(2026, 11, 14);
    expect(follows({ startDate }, moved)).toEqual(expect.arrayContaining(time));
  });

  test("a time the user dragged it to is newer than the one they typed", () => {
    expect(follows({ endTime: "10:00" }, moved, true)).toEqual(
      expect.arrayContaining(time)
    );
  });
});
