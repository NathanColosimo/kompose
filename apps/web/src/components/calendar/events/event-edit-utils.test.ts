/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { eventSaveDisabledScopes } from "@kompose/state/recurrence-scope-options";
import { Temporal } from "temporal-polyfill";
import {
  buildTemporalPayload,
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
