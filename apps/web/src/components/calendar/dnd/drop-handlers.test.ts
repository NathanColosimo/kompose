/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import {
  allDayDates,
  buildAllDayUpdate,
  buildGoogleTimedUpdate,
  buildTaskMoveUpdate,
  buildTaskResizeUpdate,
  buildTaskUnscheduleUpdate,
  draggedRange,
  googleDropScopes,
  movedByDays,
  movedTogether,
} from "./drop-handlers";
import type { Landing } from "./moving-item";
import type { ActiveGoogleEventData } from "./types";

const zoned = (iso: string) => Temporal.ZonedDateTime.from(iso);

/** What's saved for an event dragged to `target` in the hours. */
function dropEvent(
  data: ActiveGoogleEventData,
  target: Temporal.ZonedDateTime
) {
  const range = draggedRange(data, target);
  return range && buildGoogleTimedUpdate(data, range);
}

describe("an event dropped in the hours", () => {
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
    const update = dropEvent(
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

  test("moves an overnight event by its second day's part", () => {
    const start = zoned("2026-11-10T23:00:00-05:00[America/New_York]");
    const update = dropEvent(
      {
        accountId: "acct",
        calendarId: "cal",
        end: start.add({ hours: 3 }),
        event: {
          end: { dateTime: "2026-11-11T02:00:00-05:00" },
          id: "party",
          start: { dateTime: "2026-11-10T23:00:00-05:00" },
        },
        grabOffsetMinutes: 60,
        start,
        type: "google-event",
      },
      zoned("2026-11-12T00:00:00-05:00[America/New_York]")
    );
    expect(update?.event.start.dateTime).toBe("2026-11-11T23:00:00-05:00");
    expect(update?.event.end.dateTime).toBe("2026-11-12T02:00:00-05:00");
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
  const moved = dropEvent(
    { ...dragged, type: "google-event" },
    start.add({ hours: 2 })
  );
  const resized = dropEvent(
    { ...dragged, direction: "end", type: "google-event-resize" },
    start.add({ hours: 3 })
  );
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
  const times = { end: start.add({ minutes: 30 }), start };
  const resize = {
    ...times,
    direction: "end",
    task,
    type: "task-resize",
  } as const;

  test("only a resize changes the duration of following occurrences", () => {
    const moved = buildTaskMoveUpdate(task, start.add({ days: 1, hours: 1 }));
    expect(moved?.task).toEqual({
      startDate: Temporal.PlainDate.from("2026-11-11"),
      startTime: Temporal.PlainTime.from("10:00"),
    });

    const resized = buildTaskResizeUpdate(resize, {
      end: start.add({ minutes: 45 }),
      start,
    });
    expect(resized?.task.durationMinutes).toBe(45);
  });

  test("drops back where they started build no update", () => {
    expect(dropEvent({ ...event, type: "google-event" }, start)).toBeNull();
    expect(buildTaskMoveUpdate(task, start)).toBeNull();
    expect(buildTaskResizeUpdate(resize, times)).toBeNull();
  });

  test("on a day, a task loses its time, even on its own day", () => {
    const day = start.toPlainDate();
    const update = buildTaskMoveUpdate(task, day);
    expect(update?.task).toEqual({ startDate: day, startTime: null });
    expect(buildTaskMoveUpdate({ ...task, startTime: null }, day)).toBeNull();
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

describe("several tasks dropped together", () => {
  const list = [
    { durationMinutes: 30, id: "a", startDate: null, startTime: null },
    {
      durationMinutes: 50,
      id: "b",
      startDate: Temporal.PlainDate.from("2026-11-10"),
      startTime: Temporal.PlainTime.from("09:30"),
    },
    { durationMinutes: 60, id: "c", startDate: null, startTime: null },
  ] as Task[];
  const drop = (landing: Landing) =>
    movedTogether(list, landing, "America/New_York").map(
      ({ id, startDate, startTime }) =>
        `${id} ${startDate} ${startTime?.toString({ smallestUnit: "minute" })}`
    );
  const day = Temporal.PlainDate.from("2026-11-10");

  test("on an hour, follow one another from the next quarter hour", () => {
    const start = zoned("2026-11-12T14:00-05:00[America/New_York]");
    expect(drop({ type: "hours", end: start, start })).toEqual([
      "a 2026-11-12 14:00",
      "b 2026-11-12 14:30",
      "c 2026-11-12 15:30",
    ]);
  });

  test("on a day of the month, keep their times, and one there already stays", () => {
    expect(drop({ type: "own-times", first: day, last: day })).toEqual([
      "a 2026-11-10 undefined",
      "c 2026-11-10 undefined",
    ]);
  });

  test("in the all-day row, all lose their times", () => {
    expect(drop({ type: "all-day", first: day, last: day })).toEqual([
      "a 2026-11-10 undefined",
      "b 2026-11-10 undefined",
      "c 2026-11-10 undefined",
    ]);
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
    expect(buildAllDayUpdate(bar, allDayDates(bar, 1))?.event).toMatchObject({
      start: { date: "2026-03-08" },
      end: { date: "2026-03-11" },
    });
    expect(buildAllDayUpdate(bar, allDayDates(bar, 0))).toBeNull();
  });
  test("dropping into hours gives a bar one hour, even at its original midnight", () => {
    const timed = dropEvent(bar, start)?.event;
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
    const same = buildAllDayUpdate(timed, allDayDates(timed, 0));
    expect(same?.event.start).toEqual({
      date: "2026-03-07",
      timeZone: "America/New_York",
    });
    expect(same?.event.end).toEqual({ date: "2026-03-08" });
    const longer = { ...timed, end: timed.end.add({ minutes: 1 }) };
    expect(
      buildAllDayUpdate(longer, allDayDates(longer, 1))?.event.end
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
    following: true,
  });
  expect(disabled([monday, tuesday])).toEqual({ all: true, following: true });
});

describe("a drag across the month", () => {
  const timeZone = "America/New_York";
  const day = (iso: string) => ({
    date: Temporal.PlainDate.from(iso),
    timeZone,
    type: "month-day" as const,
  });
  const task = (startDate: string, startTime: string | null) =>
    ({
      durationMinutes: 90,
      startDate: Temporal.PlainDate.from(startDate),
      startTime: startTime && Temporal.PlainTime.from(startTime),
    }) as Task;

  test("keeps the clock time and length where the clocks change", () => {
    const start = zoned("2026-10-30T23:00:00-04:00[America/New_York]");
    const event = {
      accountId: "acct",
      calendarId: "cal",
      end: start.add({ hours: 3 }),
      event: { id: "party", start: {}, end: {} },
      start,
      type: "google-event" as const,
    };
    expect(movedByDays(event, 3, day("2026-11-02"))).toEqual({
      end: zoned("2026-11-03T02:00:00-05:00[America/New_York]"),
      start: zoned("2026-11-02T23:00:00-05:00[America/New_York]"),
      type: "month",
    });
    expect(
      movedByDays(
        { task: task("2026-10-30", "09:00"), type: "task" },
        3,
        day("2026-11-02")
      )
    ).toEqual({
      end: zoned("2026-11-02T10:30:00-05:00[America/New_York]"),
      start: zoned("2026-11-02T09:00:00-05:00[America/New_York]"),
      type: "month",
    });
  });

  test("puts a row from the list on the day under the pointer, at its own time", () => {
    const dropped = (startTime: string | null) =>
      movedByDays(
        { isRow: true, task: task("2026-10-30", startTime), type: "task" },
        -40,
        day("2026-11-02")
      );
    expect(dropped("09:00")).toEqual({
      end: zoned("2026-11-02T10:30:00-05:00[America/New_York]"),
      start: zoned("2026-11-02T09:00:00-05:00[America/New_York]"),
      type: "month",
    });
    const { date } = day("2026-11-02");
    expect(dropped(null)).toEqual({ first: date, last: date, type: "all-day" });
  });

  test("shifts every date of an all-day event, grabbed anywhere", () => {
    expect(
      movedByDays(
        {
          accountId: "acct",
          calendarId: "cal",
          end: zoned("2026-12-29T00:00:00-05:00[America/New_York]"),
          event: { id: "trip", start: { date: "2026-12-26" }, end: {} },
          start: zoned("2026-12-26T00:00:00-05:00[America/New_York]"),
          type: "google-event",
        },
        -7,
        day("2026-12-21")
      )
    ).toEqual({
      first: Temporal.PlainDate.from("2026-12-19"),
      last: Temporal.PlainDate.from("2026-12-21"),
      type: "all-day",
    });
  });
});
