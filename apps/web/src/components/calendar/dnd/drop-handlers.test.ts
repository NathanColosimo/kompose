/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { taskUpdateCodec } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import {
  buildGoogleMoveUpdate,
  buildGoogleResizeUpdate,
  buildTaskMoveUpdate,
  buildTaskResizeUpdate,
  buildTaskUnscheduleUpdate,
} from "./drop-handlers";

const zoned = (iso: string) => Temporal.ZonedDateTime.from(iso);

describe("buildGoogleMoveUpdate", () => {
  test("preserves duration and writes the event's time zone", () => {
    const occurrence: GoogleEvent = {
      end: {
        dateTime: "2026-11-10T20:30:00-05:00",
        timeZone: "America/New_York",
      },
      id: "sync_20261110T000000Z",
      originalStartTime: {
        dateTime: "2026-11-10T09:00:00+09:00",
        timeZone: "Asia/Tokyo",
      },
      recurringEventId: "sync",
      start: {
        dateTime: "2026-11-10T19:30:00-05:00",
        timeZone: "America/New_York",
      },
    };
    const start = zoned("2026-11-10T19:30:00-05:00[America/New_York]");
    const update = buildGoogleMoveUpdate(
      {
        accountId: "acct",
        calendarId: "cal",
        end: start.add({ hours: 1 }),
        event: occurrence,
        start,
        type: "google-event",
      },
      start.add({ days: 1 })
    );
    expect(update?.event.end.dateTime).toBe("2026-11-11T20:30:00-05:00");
    expect(update?.event.start.timeZone).toBe("America/New_York");
    expect(update?.event.start.dateTime).toBe("2026-11-11T19:30:00-05:00");
  });
});

test("a moved or resized event is sent with its guests", () => {
  // The web has no guests UI: a save that left them out would uninvite them.
  const attendees = [
    { email: "me@example.com", organizer: true, self: true },
    { email: "guest@example.com", responseStatus: "accepted" },
  ];
  const start = zoned("2026-11-10T09:00:00-05:00[America/New_York]");
  const dragged = {
    accountId: "acct",
    calendarId: "cal",
    end: start.add({ hours: 1 }),
    event: {
      attendees,
      end: { dateTime: "2026-11-10T10:00:00-05:00" },
      id: "review",
      start: { dateTime: "2026-11-10T09:00:00-05:00" },
    },
    start,
  };
  const moved = buildGoogleMoveUpdate(
    { ...dragged, type: "google-event" },
    start.add({ hours: 2 })
  );
  const resized = buildGoogleResizeUpdate({
    data: { ...dragged, direction: "end", type: "google-event-resize" },
    targetDateTime: start.add({ hours: 3 }),
  });
  expect(moved?.event.attendees).toEqual(attendees);
  expect(resized?.event.attendees).toEqual(attendees);
});

describe("calendar drops", () => {
  const start = zoned("2026-11-10T09:00:00-05:00[America/New_York]");
  const event = {
    accountId: "acct",
    calendarId: "cal",
    end: start.add({ hours: 1 }),
    event: {
      end: { dateTime: "2026-11-10T10:00:00-05:00" },
      id: "sync_20261110T140000Z",
      recurringEventId: "sync",
      start: { dateTime: "2026-11-10T09:00:00-05:00" },
    },
    start,
  };
  const task = {
    durationMinutes: 30,
    id: "task",
    seriesMasterId: "series",
    startDate: start.toPlainDate(),
    startTime: start.toPlainTime(),
  } as TaskSelectDecoded;

  test("only a resize changes the duration of following occurrences", () => {
    const moved = buildTaskMoveUpdate(task, start.add({ days: 1, hours: 1 }));
    expect(moved && taskUpdateCodec.encode(moved.task)).toEqual({
      startDate: "2026-11-11",
      startTime: "10:00:00",
    });

    const resized = buildTaskResizeUpdate({
      direction: "end",
      targetDateTime: start.add({ minutes: 45 }),
      task,
      timeZone: start.timeZoneId,
    });
    expect(resized?.task.durationMinutes).toBe(45);
  });

  test("drops back where they started build no update", () => {
    expect(
      buildGoogleMoveUpdate({ ...event, type: "google-event" }, start)
    ).toBeNull();
    expect(
      buildGoogleResizeUpdate({
        data: { ...event, direction: "end", type: "google-event-resize" },
        targetDateTime: event.end,
      })
    ).toBeNull();
    expect(buildTaskMoveUpdate(task, start)).toBeNull();
    expect(
      buildTaskResizeUpdate({
        direction: "start",
        targetDateTime: start,
        task,
        timeZone: "America/New_York",
      })
    ).toBeNull();
  });

  test("on the sidebar list the task is already in, build no update", () => {
    // A save would still bump the task to the top of the Inbox.
    const inboxTask = { ...task, startDate: null, startTime: null };
    const unplannedTask = { ...task, startTime: null };
    expect(buildTaskUnscheduleUpdate(inboxTask, null)).toBeNull();
    expect(
      buildTaskUnscheduleUpdate(unplannedTask, start.toPlainDate())
    ).toBeNull();
    expect(buildTaskUnscheduleUpdate(task, null)?.task.startDate).toBeNull();
  });
});
