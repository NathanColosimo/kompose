/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import {
  buildAllDayUpdate,
  buildGoogleMoveUpdate,
  buildGoogleResizeUpdate,
  buildTaskMoveUpdate,
  buildTaskResizeUpdate,
  buildTaskUnscheduleUpdate,
  googleDropScopes,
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
  } as Task;
  const drag = { type: "task", task } as const;

  test("only a resize changes the duration of following occurrences", () => {
    const moved = buildTaskMoveUpdate(task, start.add({ days: 1, hours: 1 }));
    expect(moved?.task).toEqual({
      startDate: Temporal.PlainDate.from("2026-11-11"),
      startTime: Temporal.PlainTime.from("10:00"),
    });

    const resized = buildTaskResizeUpdate({
      direction: "end",
      targetDateTime: start.add({ minutes: 45 }),
      task,
      timeZone: start.timeZoneId,
    });
    expect(resized?.task.durationMinutes).toBe(45);
  });

  test("a drop on the sidebar doesn't send the duration, which may be out of date", () => {
    const day = start.toPlainDate();
    const dateList = { sidebarTargetDate: day };
    expect(buildTaskUnscheduleUpdate(drag, dateList)?.task).toEqual({
      startDate: day,
      startTime: null,
    });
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

  test("only the date list keeps a date, even when a tag is named Today", () => {
    const tag = { activeTab: "Today", sidebarTargetDate: undefined };
    const inbox = buildTaskUnscheduleUpdate(drag, tag);
    expect(inbox?.task.startDate).toBeNull();
    expect(inbox?.task.startTime).toBeNull();

    const dateList = {
      sidebarTargetDate: start.add({ days: 2 }).toPlainDate(),
    };
    const dated = buildTaskUnscheduleUpdate(drag, dateList);
    expect(dated?.task.startDate?.toString()).toBe("2026-11-12");
    expect(dated?.task.startTime).toBeNull();
    expect(
      buildTaskUnscheduleUpdate({ ...drag, blockId: "block" }, dateList)
    ).toBeNull();
  });

  test("on the sidebar list the task is already in, build no update", () => {
    // A save would still bump the task to the top of the Inbox.
    const inbox = {
      ...drag,
      task: { ...task, startDate: null, startTime: null },
    };
    const unplanned = { ...drag, task: { ...task, startTime: null } };
    const dateList = { sidebarTargetDate: start.toPlainDate() };
    expect(buildTaskUnscheduleUpdate(inbox, {})).toBeNull();
    expect(buildTaskUnscheduleUpdate(unplanned, dateList)).toBeNull();
    expect(buildTaskUnscheduleUpdate(drag, {})?.task.startDate).toBeNull();
  });
});

describe("all-day drops", () => {
  const start = zoned("2026-03-07T00:00-05:00[America/New_York]");
  const bar = {
    accountId: "a",
    calendarId: "c",
    type: "google-event" as const,
    start,
    end: start.add({ days: 3 }),
    event: {
      id: "trip",
      start: { date: "2026-03-07" },
      end: { date: "2026-03-10" },
    },
  };
  test("a shift across the clock change keeps the whole bar and exclusive end", () => {
    expect(buildAllDayUpdate(bar, 1)?.event).toMatchObject({
      start: { date: "2026-03-08" },
      end: { date: "2026-03-11" },
    });
    expect(buildAllDayUpdate(bar, 0)).toBeNull();
  });
  test("dropping into hours gives a bar one hour, even at its original midnight", () => {
    const timed = buildGoogleMoveUpdate(bar, start)?.event;
    expect(timed?.start.dateTime).toBe("2026-03-07T00:00:00-05:00");
    expect(timed?.end.dateTime).toBe("2026-03-07T01:00:00-05:00");
    expect(timed?.start.date).toBeUndefined();
  });
  test("a timed event includes its last day unless it ends at midnight", () => {
    const timed = {
      ...bar,
      start: start.add({ hours: 22 }),
      end: start.add({ days: 1 }),
      event: {
        id: "trip",
        start: {
          dateTime: "2026-03-07T22:00:00-05:00",
          timeZone: "America/New_York",
        },
        end: { dateTime: "2026-03-08T00:00:00-05:00" },
      },
    };
    const same = buildAllDayUpdate(timed, 0);
    expect(same?.event.start).toEqual({
      date: "2026-03-07",
      timeZone: "America/New_York",
    });
    expect(same?.event.end).toEqual({ date: "2026-03-08" });
    expect(
      buildAllDayUpdate({ ...timed, end: timed.end.add({ minutes: 1 }) }, 1)
        ?.event.end
    ).toEqual({ date: "2026-03-10" });
  });
});

test("a recurring drop offers only scopes that can keep its new date and kind", () => {
  const master = {
    id: "weekly",
    recurrence: ["RRULE:FREQ=WEEKLY"],
    start: { date: "2026-12-11" },
    end: { date: "2026-12-12" },
  };
  const occurrence = {
    ...master,
    id: "first",
    recurringEventId: master.id,
    originalStartTime: master.start,
  };
  const edited = {
    ...occurrence,
    start: { dateTime: "2026-12-11T09:00:00Z" },
    end: { dateTime: "2026-12-11T10:00:00Z" },
  };
  const series = { data: master, ruleReady: true, ruleFailed: false };
  const scopes = (event: GoogleEvent, change: GoogleEvent) =>
    googleDropScopes(event, change, series, "UTC").disabled;
  expect(scopes(occurrence, edited)).toEqual({ all: true, following: true });
  expect(
    scopes(occurrence, {
      ...occurrence,
      start: { date: "2026-12-12" },
      end: { date: "2026-12-13" },
    })
  ).toEqual({ all: true, following: true });
  const later = { ...occurrence, originalStartTime: { date: "2026-12-18" } };
  expect(scopes(later, edited)).toEqual({ all: true, following: false });
});

test("moving within Sunday in LA can cross midnight for a New York series", () => {
  const at = (hour: string) => ({
    dateTime: `2026-12-14T${hour}:00:00-05:00`,
    timeZone: "America/New_York",
  });
  const master = { id: "weekly", start: at("01"), end: at("02") };
  const first = {
    ...master,
    id: "first",
    recurringEventId: master.id,
    originalStartTime: master.start,
  };
  const series = { data: master, ruleReady: true, ruleFailed: false };
  const scopes = (dateTime: string) =>
    googleDropScopes(
      first,
      { ...first, start: { dateTime } },
      series,
      "America/Los_Angeles"
    ).disabled;
  // 10pm to 6pm vs. 10pm to 9pm in Los Angeles.
  expect(scopes("2026-12-13T21:00:00-05:00")).toEqual({
    all: true,
    following: true,
  });
  expect(scopes("2026-12-14T00:00:00-05:00")).toEqual({});
});

test("a split must not restart COUNT or keep a timed UNTIL on an all-day event", () => {
  const at = (day: number) => ({ dateTime: `2026-12-${day}T09:00:00Z` });
  const event = {
    id: "third",
    recurringEventId: "daily",
    originalStartTime: at(13),
    start: at(13),
    end: { dateTime: "2026-12-13T10:00:00Z" },
  };
  const allDay = {
    ...event,
    start: { date: "2026-12-13" },
    end: { date: "2026-12-14" },
  };
  const scopes = (end: string, edited: GoogleEvent) =>
    googleDropScopes(
      event,
      edited,
      {
        data: {
          id: "daily",
          start: at(11),
          end: { dateTime: "2026-12-11T10:00:00Z" },
          recurrence: [`RRULE:FREQ=DAILY;${end}`],
        },
        ruleReady: true,
        ruleFailed: false,
      },
      "UTC"
    ).disabled;
  for (const end of ["COUNT=4", "UNTIL=20261214T090000Z"]) {
    expect(scopes(end, allDay)).toEqual({ all: true, following: true });
  }
  const later = { ...event, start: { dateTime: "2026-12-13T09:30:00Z" } };
  expect(scopes("COUNT=4", later)).toEqual({ following: true });
  expect(scopes("UNTIL=20261214T090000Z", later)).toEqual({});
});

test("a split needs one rule that includes the dropped day", () => {
  const day = (date: string) => ({ date: `2026-12-${date}` });
  const event = {
    id: "monday",
    recurringEventId: "weekly",
    start: day("14"),
    end: day("15"),
  };
  const moved = { ...event, start: day("15"), end: day("16") };
  const monday = "RRULE:FREQ=WEEKLY;BYDAY=MO";
  const tuesday = "RRULE:FREQ=WEEKLY;BYDAY=TU";
  const disabled = (recurrence: string[]) =>
    googleDropScopes(
      event,
      moved,
      {
        data: {
          id: "weekly",
          start: day("07"),
          end: day("08"),
          recurrence,
        },
        ruleReady: true,
        ruleFailed: false,
      },
      "UTC"
    ).disabled;
  expect(disabled([monday])).toEqual({ all: true, following: true });
  expect(disabled([`${monday},TU`])).toEqual({ all: true, following: false });
  expect(disabled(["EXDATE;VALUE=DATE:20261222", `${monday},TU`])).toEqual({
    all: true,
    following: false,
  });
  expect(disabled([monday, tuesday])).toEqual({ all: true, following: true });
});
