/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { GoogleEventWithSource } from "@kompose/state/atoms/google-data";
import { Temporal } from "temporal-polyfill";
import type { PlannedNotification } from "./planned-notifications";
import {
  notificationChanges,
  plannedNotifications,
} from "./planned-notifications";

const NEW_YORK = "America/New_York";
/** Wednesday, 9:00 AM in New York. */
const NOW = Temporal.Instant.from("2026-12-02T14:00:00Z");
const ALL_ON = {
  dueAlertTime: "09:00",
  dueAlerts: true,
  eventAlerts: true,
  taskLeadMinutes: 0,
  taskReminders: true,
} as const;

const task = (
  id: string,
  startDate: string | null,
  startTime: string | null,
  status: "done" | "in_progress" | "todo" = "todo"
) => ({
  alert: null,
  dueDate: null,
  id,
  startDate: startDate ? Temporal.PlainDate.from(startDate) : null,
  startTime: startTime ? Temporal.PlainTime.from(startTime) : null,
  status,
  title: `Task ${id}`,
});

/** A task with no start that is due on a day. */
const due = (
  id: string,
  dueDate: string,
  status: "done" | "todo" = "todo"
) => ({
  ...task(id, null, null, status),
  dueDate: Temporal.PlainDate.from(dueDate),
});

type GoogleEvent = GoogleEventWithSource["event"];

const event = (
  id: string,
  start: GoogleEvent["start"],
  rest: Partial<GoogleEvent> = {}
): GoogleEventWithSource => ({
  accountId: "acct",
  calendarId: "work",
  event: {
    end: start,
    id,
    reminders: { useDefault: true },
    start,
    summary: `Event ${id}`,
    ...rest,
  },
});

/** A calendar whose events alert 10 minutes before by default. */
const CALENDARS = [
  {
    accountId: "acct",
    calendar: {
      defaultReminders: [
        { method: "popup", minutes: 10 },
        { method: "email", minutes: 60 },
      ],
      id: "work",
    },
  },
];

function plan(
  input: Partial<Parameters<typeof plannedNotifications>[0]>
): PlannedNotification[] {
  return plannedNotifications({
    calendars: CALENDARS,
    events: [],
    now: NOW,
    settings: ALL_ON,
    tasks: [],
    timeZone: NEW_YORK,
    ...input,
  });
}

/** Each notification as "id @ local time", in the order planned. */
function shown(planned: PlannedNotification[], timeZone = NEW_YORK) {
  return planned.map(
    ({ fireAt, id }) =>
      `${id} @ ${Temporal.Instant.fromEpochMilliseconds(fireAt)
        .toZonedDateTimeISO(timeZone)
        .toPlainDateTime()
        .toString({ smallestUnit: "minute" })}`
  );
}

test("a task with a start time is reminded at its start, with the time as the body", () => {
  const [reminder] = plan({ tasks: [task("a", "2026-12-02", "15:00")] });
  expect(reminder).toEqual({
    body: "3:00 PM",
    fireAt: Temporal.Instant.from("2026-12-02T20:00:00Z").epochMilliseconds,
    id: "task:a",
    target: {
      kind: "task",
      startsAt: Temporal.Instant.from("2026-12-02T20:00:00Z").epochMilliseconds,
      taskId: "a",
    },
    title: "Task a",
  });
});

test("the lead time moves a task's reminder earlier", () => {
  const planned = plan({
    settings: { ...ALL_ON, taskLeadMinutes: 15 },
    tasks: [task("a", "2026-12-02", "15:00")],
  });
  expect(shown(planned)).toEqual(["task:a @ 2026-12-02T14:45"]);
  expect(planned[0]?.body).toBe("3:00 PM");
});

test("a reminder shows on the whole minute, whatever seconds the stored time has", () => {
  const planned = plan({
    events: [
      event("e", { dateTime: "2026-12-02T16:00:20.500-05:00" }),
      event("f", { dateTime: "2026-12-02T17:00:00-05:00" }),
    ],
    tasks: [
      task("a", "2026-12-02", "15:00"),
      task("b", "2026-12-02", "15:30:42.250"),
    ],
  });
  expect(planned.map(({ fireAt, id }) => `${id} ${fireAt % 60_000}`)).toEqual([
    "task:a 0",
    "task:b 0",
    "event:acct:work:e:10 0",
    "event:acct:work:f:10 0",
  ]);
  expect(shown(planned)).toEqual([
    "task:a @ 2026-12-02T15:00",
    "task:b @ 2026-12-02T15:30",
    "event:acct:work:e:10 @ 2026-12-02T15:50",
    "event:acct:work:f:10 @ 2026-12-02T16:50",
  ]);
});

test('a task\'s own alert comes before the lead time in Settings, and "none" silences it', () => {
  const at = task("a", "2026-12-02", "15:00");
  const planned = plan({
    settings: { ...ALL_ON, taskLeadMinutes: 15 },
    tasks: [
      { ...at, alert: "60", id: "hour" },
      { ...at, alert: "0", id: "start" },
      { ...at, alert: "none", id: "silent" },
      { ...at, id: "default" },
    ],
  });
  expect(shown(planned)).toEqual([
    "task:hour @ 2026-12-02T14:00",
    "task:default @ 2026-12-02T14:45",
    "task:start @ 2026-12-02T15:00",
  ]);
});

test("a reminder that shows the day before says which day the task is on", () => {
  const [reminder] = plan({
    settings: { ...ALL_ON, taskLeadMinutes: 10 },
    tasks: [task("a", "2026-12-03", "00:05")],
  });
  expect(reminder?.body).toBe("Tomorrow, 12:05 AM");
});

test("no reminder for a done task, one with no time, one with only a day, or one already started", () => {
  const planned = plan({
    tasks: [
      task("done", "2026-12-02", "15:00", "done"),
      task("day-only", "2026-12-02", null),
      task("inbox", null, null),
      task("earlier", "2026-12-02", "08:30"),
      task("doing", "2026-12-02", "16:00", "in_progress"),
    ],
  });
  expect(shown(planned)).toEqual(["task:doing @ 2026-12-02T16:00"]);
});

test("a switch that is off plans nothing of its kind", () => {
  const input = {
    events: [event("e", { dateTime: "2026-12-02T20:00:00Z" })],
    tasks: [task("a", "2026-12-02", "15:00"), due("d", "2026-12-03")],
  };
  expect(
    shown(plan({ ...input, settings: { ...ALL_ON, taskReminders: false } }))
  ).toEqual([
    "event:acct:work:e:10 @ 2026-12-02T14:50",
    "due:d @ 2026-12-03T09:00",
  ]);
  expect(
    shown(plan({ ...input, settings: { ...ALL_ON, eventAlerts: false } }))
  ).toEqual(["task:a @ 2026-12-02T15:00", "due:d @ 2026-12-03T09:00"]);
  expect(
    shown(plan({ ...input, settings: { ...ALL_ON, dueAlerts: false } }))
  ).toEqual([
    "event:acct:work:e:10 @ 2026-12-02T14:50",
    "task:a @ 2026-12-02T15:00",
  ]);
});

test("a task that is due and not done is told of that day, at the time in Settings", () => {
  const planned = plan({
    settings: { ...ALL_ON, dueAlertTime: "07:30" },
    tasks: [
      // 7:30 has passed today.
      due("today", "2026-12-02"),
      due("tomorrow", "2026-12-03"),
      due("done", "2026-12-03", "done"),
      // Its start reminds too: the two say different things.
      {
        ...task("both", "2026-12-04", "15:00"),
        dueDate: Temporal.PlainDate.from("2026-12-04"),
      },
    ],
  });
  expect(shown(planned)).toEqual([
    "due:tomorrow @ 2026-12-03T07:30",
    "due:both @ 2026-12-04T07:30",
    "task:both @ 2026-12-04T15:00",
  ]);
  expect(planned[0]).toMatchObject({
    body: "Due today",
    target: { kind: "due", taskId: "tomorrow" },
    title: "Task tomorrow",
  });
});

test("up to three tasks due the same day are told of one by one, and more as one", () => {
  const three = ["a", "b", "c"].map((id) => due(id, "2026-12-03"));
  expect(shown(plan({ tasks: three }))).toEqual([
    "due:a @ 2026-12-03T09:00",
    "due:b @ 2026-12-03T09:00",
    "due:c @ 2026-12-03T09:00",
  ]);
  const planned = plan({
    tasks: [...three, due("d", "2026-12-03"), due("e", "2026-12-03")],
  });
  expect(planned).toEqual([
    {
      body: "Task a, Task b, Task c and 2 more",
      fireAt: Temporal.Instant.from("2026-12-03T14:00:00Z").epochMilliseconds,
      id: "due:2026-12-03",
      target: { kind: "dueList" },
      title: "5 tasks due today",
    },
  ]);
});

test("an event on the calendar's defaults alerts at its popup reminders only", () => {
  const [alert, ...rest] = plan({
    events: [
      event("e", { dateTime: "2026-12-02T20:00:00Z" }, { location: "Room 4" }),
    ],
  });
  expect(rest).toEqual([]);
  expect(alert).toEqual({
    body: "3:00 PM · Room 4",
    fireAt: Temporal.Instant.from("2026-12-02T19:50:00Z").epochMilliseconds,
    id: "event:acct:work:e:10",
    target: {
      accountId: "acct",
      calendarId: "work",
      date: "2026-12-02",
      eventId: "e",
      kind: "event",
    },
    title: "Event e",
  });
});

test("an event's own reminders replace the defaults, one alert each", () => {
  const planned = plan({
    events: [
      event(
        "e",
        { dateTime: "2026-12-03T20:00:00Z" },
        {
          reminders: {
            overrides: [
              { method: "popup", minutes: 30 },
              { method: "email", minutes: 5 },
              { method: "popup", minutes: 1440 },
            ],
            useDefault: false,
          },
        }
      ),
    ],
  });
  expect(shown(planned)).toEqual([
    "event:acct:work:e:1440 @ 2026-12-02T15:00",
    "event:acct:work:e:30 @ 2026-12-03T14:30",
  ]);
  expect(planned[0]?.body).toBe("Tomorrow, 3:00 PM");
});

test("no alert for an event with reminders turned off, or with none known", () => {
  const start = { dateTime: "2026-12-02T20:00:00Z" };
  expect(
    plan({
      events: [
        event("off", start, { reminders: { useDefault: false } }),
        event("unknown", start, { reminders: undefined }),
      ],
    })
  ).toEqual([]);
});

test("an all-day event alerts only when it has a reminder of its own, counted from its midnight", () => {
  const planned = plan({
    events: [
      // 900 minutes before midnight is 9:00 AM the day before.
      event(
        "trip",
        { date: "2026-12-04" },
        {
          reminders: {
            overrides: [{ method: "popup", minutes: 900 }],
            useDefault: false,
          },
        }
      ),
      event("birthday", { date: "2026-12-04" }),
    ],
  });
  expect(shown(planned)).toEqual([
    "event:acct:work:trip:900 @ 2026-12-03T09:00",
  ]);
  expect(planned[0]?.body).toBe("Tomorrow");
});

test("each occurrence of a repeating event has its own alert", () => {
  const standup = (day: string) =>
    event(
      `standup_${day}`,
      { dateTime: `2026-12-${day}T14:30:00Z` },
      { recurringEventId: "standup" }
    );
  expect(shown(plan({ events: [standup("03"), standup("04")] }))).toEqual([
    "event:acct:work:standup_03:10 @ 2026-12-03T09:20",
    "event:acct:work:standup_04:10 @ 2026-12-04T09:20",
  ]);
});

test("no alert for a cancelled event or one the user declined", () => {
  const start = { dateTime: "2026-12-02T20:00:00Z" };
  const planned = plan({
    events: [
      event("cancelled", start, { status: "cancelled" }),
      event("declined", start, {
        attendees: [
          { email: "ana@example.com", responseStatus: "accepted" },
          { responseStatus: "declined", self: true },
        ],
      }),
      event("accepted", start, {
        attendees: [{ responseStatus: "accepted", self: true }],
      }),
    ],
  });
  expect(planned.map(({ id }) => id)).toEqual(["event:acct:work:accepted:10"]);
});

test("the next 64 of every kind together in four weeks are planned, soonest first", () => {
  const hourly = Array.from({ length: 40 }, (_, hour) =>
    event(`e${hour}`, { dateTime: NOW.add({ hours: hour + 1 }).toString() })
  );
  // One a day from tomorrow: its start at 8:00, and due the day after.
  const daily = Array.from({ length: 40 }, (_, day) => {
    const date = Temporal.PlainDate.from("2026-12-03").add({ days: day });
    return {
      ...task(`t${day}`, date.toString(), "08:00"),
      dueDate: date.add({ days: 1 }),
    };
  });
  const planned = plan({ events: hourly.reverse(), tasks: daily });
  expect(planned).toHaveLength(64);
  const times = planned.map(({ fireAt }) => fireAt);
  expect(times).toEqual(times.toSorted((a, b) => a - b));
  // The 40 hours of events end on the second day; the other 24 are the
  // tasks' starts and due days in turn, and stop mid-morning on the 15th.
  expect(shown(planned).slice(-3)).toEqual([
    "task:t11 @ 2026-12-14T08:00",
    "due:t10 @ 2026-12-14T09:00",
    "task:t12 @ 2026-12-15T08:00",
  ]);
  // Four weeks on from 9:00 on the 2nd is 9:00 on the 30th.
  expect(
    shown(
      plan({
        tasks: [
          task("in", "2026-12-30", "08:00"),
          task("out", "2026-12-30", "09:30"),
        ],
      })
    )
  ).toEqual(["task:in @ 2026-12-30T08:00"]);
});

test("in another time zone a task keeps its wall time and an event its moment", () => {
  const planned = plan({
    events: [event("e", { dateTime: "2026-12-02T20:00:00Z" })],
    tasks: [task("a", "2026-12-02", "15:00")],
    timeZone: "America/Los_Angeles",
  });
  expect(shown(planned, "America/Los_Angeles")).toEqual([
    "event:acct:work:e:10 @ 2026-12-02T11:50",
    "task:a @ 2026-12-02T15:00",
  ]);
  expect(planned[0]?.body).toBe("12:00 PM");
});

test("across a clock change a task is still reminded at its wall time", () => {
  // Clocks go forward at 2:00 AM on March 14, 2027 in New York.
  const planned = plan({
    now: Temporal.Instant.from("2027-03-13T17:00:00Z"),
    settings: { ...ALL_ON, taskLeadMinutes: 30 },
    tasks: [
      task("before", "2027-03-13", "23:00"),
      task("skipped", "2027-03-14", "02:30"),
      task("after", "2027-03-14", "09:00"),
    ],
  });
  expect(shown(planned)).toEqual([
    "task:before @ 2027-03-13T22:30",
    // 2:30 AM doesn't exist that night; the task is at 3:30.
    "task:skipped @ 2027-03-14T03:00",
    "task:after @ 2027-03-14T08:30",
  ]);
  const instants = planned.map(({ fireAt }) =>
    Temporal.Instant.fromEpochMilliseconds(fireAt).toString()
  );
  expect(instants).toEqual([
    "2027-03-14T03:30:00Z",
    "2027-03-14T07:00:00Z",
    "2027-03-14T12:30:00Z",
  ]);
});

const pending = (planned: PlannedNotification[]) =>
  planned.map(({ body, fireAt, id, title }) => ({ body, fireAt, id, title }));

test("nothing changes while the pending notifications are the planned ones", () => {
  const planned = plan({
    events: [event("e", { dateTime: "2026-12-02T20:00:00Z" })],
    tasks: [task("a", "2026-12-02", "15:00")],
  });
  expect(notificationChanges(planned, pending(planned))).toEqual({
    cancel: [],
    schedule: [],
  });
});

test("a completed task's and a deleted event's notifications are cancelled", () => {
  const before = plan({
    events: [event("e", { dateTime: "2026-12-02T20:00:00Z" })],
    tasks: [task("a", "2026-12-02", "15:00"), task("b", "2026-12-02", "16:00")],
  });
  const after = plan({
    tasks: [
      task("a", "2026-12-02", "15:00", "done"),
      task("b", "2026-12-02", "16:00"),
    ],
  });
  expect(notificationChanges(after, pending(before))).toEqual({
    cancel: ["event:acct:work:e:10", "task:a"],
    schedule: [],
  });
});

test("a moved or renamed event is scheduled again under the same id", () => {
  const before = plan({
    events: [
      event("moved", { dateTime: "2026-12-02T20:00:00Z" }),
      event("renamed", { dateTime: "2026-12-02T21:00:00Z" }),
      event("same", { dateTime: "2026-12-02T22:00:00Z" }),
    ],
  });
  const after = plan({
    events: [
      event("moved", { dateTime: "2026-12-03T20:00:00Z" }),
      event(
        "renamed",
        { dateTime: "2026-12-02T21:00:00Z" },
        { summary: "Review" }
      ),
      event("same", { dateTime: "2026-12-02T22:00:00Z" }),
    ],
  });
  const changes = notificationChanges(after, pending(before));
  expect(changes.cancel).toEqual([]);
  expect(shown(changes.schedule)).toEqual([
    "event:acct:work:renamed:10 @ 2026-12-02T15:50",
    "event:acct:work:moved:10 @ 2026-12-03T14:50",
  ]);
});

test("a new alert time for an event replaces the old one", () => {
  const start = { dateTime: "2026-12-02T20:00:00Z" };
  const before = plan({ events: [event("e", start)] });
  const after = plan({
    events: [
      event("e", start, {
        reminders: {
          overrides: [{ method: "popup", minutes: 30 }],
          useDefault: false,
        },
      }),
    ],
  });
  const changes = notificationChanges(after, pending(before));
  expect(changes.cancel).toEqual(["event:acct:work:e:10"]);
  expect(changes.schedule.map(({ id }) => id)).toEqual([
    "event:acct:work:e:30",
  ]);
});
