import { expect, test } from "bun:test";
import type { Event } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { alertNotices, alertsOf, dueAlerts, startAlertClock } from "./alerts";

const timeZone = "America/New_York";
const work = { accountId: "acct", calendarId: "work" };
const at = (time: string) =>
  Temporal.PlainDateTime.from(`2026-11-10T${time}`).toZonedDateTime(timeZone);
const ms = (time: string) => at(time).epochMilliseconds;

function event(time: string, more: Partial<Event> = {}) {
  const start = at(time);
  return {
    ...work,
    event: {
      end: { dateTime: start.add({ minutes: 30 }).toInstant().toString() },
      id: more.summary ?? "event",
      reminders: { useDefault: true },
      start: { dateTime: start.toInstant().toString() },
      ...more,
    },
  };
}

/** When each of these events alerts, as "09:50". */
function times(events: ReturnType<typeof event>[], popups = [10]) {
  const defaultReminders = [
    ...popups.map((minutes) => ({ method: "popup", minutes })),
    { method: "email", minutes: 60 },
  ];
  const calendar = { defaultReminders, id: "work", summary: "Work" };
  return alertsOf({
    calendars: [{ accountId: "acct", calendar }],
    events,
    tasks: [],
    timeZone,
  }).map((each) =>
    Temporal.Instant.fromEpochMilliseconds(each.at)
      .toZonedDateTimeISO(timeZone)
      .toPlainTime()
      .toString({ smallestUnit: "minute" })
  );
}

test("an event alerts at its own pop-up reminders, else at its calendar's", () => {
  const own = (minutes: number[]) => ({
    reminders: {
      overrides: [
        ...minutes.map((each) => ({ method: "popup", minutes: each })),
        { method: "email", minutes: 45 },
      ],
      useDefault: false,
    },
  });
  expect(times([event("10:00")])).toEqual(["09:50"]);
  expect(times([event("10:00")], [])).toEqual([]);
  expect(times([event("10:00", own([30, 5]))])).toEqual(["09:30", "09:55"]);
  expect(times([event("10:00", own([]))])).toEqual([]);
});

test("an event that is all day, declined or cancelled doesn't alert", () => {
  const attendees = [{ responseStatus: "declined", self: true }];
  expect(
    times([
      event("10:00", { start: { date: "2026-11-10" } }),
      event("10:00", { attendees }),
      event("10:00", { status: "cancelled" }),
    ])
  ).toEqual([]);
});

test("an open task alerts at its start, by the clock on the wall", () => {
  const task = {
    id: "task",
    startDate: Temporal.PlainDate.from("2026-11-10"),
    startTime: Temporal.PlainTime.from("15:00"),
    status: "todo",
    title: "Call Ana",
  } as const;
  const alerts = alertsOf({
    calendars: [],
    events: [],
    tasks: [task, { ...task, status: "done" }, { ...task, startTime: null }],
    timeZone,
  });
  expect(alerts).toEqual([
    {
      at: ms("15:00"),
      itemKey: "task",
      startsAt: ms("15:00"),
      title: "Call Ana",
    },
  ]);
});

const alert = (itemKey: string, due: string, starts: string) => ({
  at: ms(due),
  itemKey,
  startsAt: ms(starts),
  title: itemKey,
});

test("each alert is told once, and one a little late still is", () => {
  const alerts = [alert("standup", "09:50", "10:00")];
  const told = (from: string, to: string) =>
    dueAlerts(alerts, ms(from), ms(to)).length;
  expect(told("09:40", "09:49")).toBe(0);
  expect(told("09:49", "09:50")).toBe(1);
  expect(told("09:50", "09:51")).toBe(0);
  expect(told("09:40", "10:04")).toBe(1);
});

test("waking a computer tells what still helps, as one notice", () => {
  const alerts = [
    alert("task", "09:00", "09:00"),
    alert("over", "09:20", "09:30"),
    alert("lunch", "10:00", "13:00"),
    alert("review", "10:30", "15:00"),
    alert("review", "11:00", "15:00"),
    alert("call", "11:55", "12:05"),
  ];
  const due = dueAlerts(alerts, ms("08:00"), ms("12:00"));
  expect(due.map(({ itemKey }) => itemKey)).toEqual([
    "lunch",
    "review",
    "call",
  ]);
  expect(alertNotices(due, at("12:00")).map(({ title }) => title)).toEqual([
    "2 events today",
    "call",
  ]);
});

test("a notice says how long there is left", () => {
  const body = (starts: string, now: string) =>
    alertNotices(
      [{ ...alert("lunch", now, starts), location: "Room 4B" }],
      at(now)
    )[0]?.body.replaceAll("\u202f", " ");
  expect(body("13:00", "12:50")).toBe("In 10m · Today 1:00 PM · Room 4B");
  expect(body("13:00", "13:00")).toBe("Today 1:00 PM · Room 4B");
});

test("the next page tells only the alerts a page gave back", () => {
  const now = Date.now();
  let mark = now - 10 * 60_000;
  const toldUpTo = {
    read: () => mark,
    save: (time: number) => {
      mark = time;
    },
  };
  const alerts = [5, 3].map((minutesAgo) => ({
    at: now - minutesAgo * 60_000,
    itemKey: `${minutesAgo} minutes ago`,
    startsAt: now + 10 * 60_000,
    title: "Review",
  }));
  /** What a page opened now is handed, and how it gives that back. */
  const openPage = () => {
    const handed: string[] = [];
    let giveBack: (() => void) | undefined;
    startAlertClock({
      alerts,
      tell: (due, back) => {
        handed.push(...due.map(({ itemKey }) => itemKey));
        giveBack = back;
      },
      toldUpTo,
    })();
    return { giveBack, handed };
  };

  const closed = openPage();
  expect(closed.handed).toEqual(["5 minutes ago", "3 minutes ago"]);
  expect(openPage().handed).toEqual([]);
  closed.giveBack?.();
  expect(openPage().handed).toEqual(closed.handed);
  expect(openPage().handed).toEqual([]);
});
