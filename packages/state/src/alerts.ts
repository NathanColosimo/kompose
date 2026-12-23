import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "./atoms/google-data";
import { eventKey } from "./day-items";
import { formatDuration, formatScheduledAt } from "./temporal-utils";

/** A moment to tell someone of a task or an event. Times are epoch milliseconds. */
export interface Alert {
  at: number;
  /** What to ask Google for to read the event again. A task has none. */
  event?: { accountId: string; calendarId: string; eventId: string };
  /** The task's ID or the event's `eventKey`. */
  itemKey: string;
  location?: string;
  startsAt: number;
  title: string;
}

type AlertTask = Pick<
  Task,
  "id" | "startDate" | "startTime" | "status" | "title"
>;

interface AlertSources {
  calendars: CalendarWithSource[];
  events: GoogleEventWithSource[];
  tasks: AlertTask[];
  timeZone: string;
}

function taskAlerts(task: AlertTask, timeZone: string): Alert[] {
  if (task.status === "done" || !(task.startDate && task.startTime)) {
    return [];
  }
  // A time stored with seconds shows as its minute.
  const start = task.startDate.toZonedDateTime({
    plainTime: task.startTime.round({
      roundingMode: "floor",
      smallestUnit: "minute",
    }),
    timeZone,
  }).epochMilliseconds;
  return [{ at: start, itemKey: task.id, startsAt: start, title: task.title }];
}

/**
 * At the pop-up reminders the event has in Google, or its calendar's. None
 * there is none here: Google keeps quiet about it too. An all-day event has
 * no moment it starts at.
 */
function eventAlerts(
  source: GoogleEventWithSource,
  calendars: CalendarWithSource[]
): Alert[] {
  const { accountId, calendarId, event } = source;
  if (
    !event.start.dateTime ||
    event.status === "cancelled" ||
    event.eventType === "workingLocation" ||
    eventReply(event) === "declined"
  ) {
    return [];
  }
  const reminders = event.reminders?.useDefault
    ? calendars.find(
        (each) =>
          each.accountId === accountId && each.calendar.id === calendarId
      )?.calendar.defaultReminders
    : event.reminders?.overrides;
  const startsAt = Temporal.Instant.from(
    event.start.dateTime
  ).epochMilliseconds;
  return (reminders ?? [])
    .filter(({ method }) => method === "popup")
    .map(({ minutes }) => ({
      at: startsAt - minutes * 60_000,
      event: { accountId, calendarId, eventId: event.id },
      itemKey: eventKey(source),
      location: event.location,
      startsAt,
      title: event.summary || "(No title)",
    }));
}

/** Every alert of these tasks and events, past ones too, by when it's due. */
export function alertsOf({ calendars, events, tasks, timeZone }: AlertSources) {
  return [
    ...tasks.flatMap((task) => taskAlerts(task, timeZone)),
    ...events.flatMap((source) => eventAlerts(source, calendars)),
  ].sort((a, b) => a.at - b.at);
}

/** Later than this, the computer slept or Kompose was closed: the alert was missed. */
const MISSED_AFTER = 15 * 60_000;

/**
 * What to tell at `now`, after telling all up to `toldUpTo`. A missed alert
 * still helps before its event starts. A missed task's start doesn't: the
 * task is in the list.
 */
export function dueAlerts(alerts: Alert[], toldUpTo: number, now: number) {
  const due = new Map<string, Alert>();
  for (const alert of alerts) {
    if (
      alert.at > toldUpTo &&
      alert.at <= now &&
      (now - alert.at <= MISSED_AFTER || alert.startsAt > now)
    ) {
      // Two reminders of one event missed together are one.
      due.set(alert.itemKey, alert);
    }
  }
  return [...due.values()];
}

export interface AlertNotice {
  /** What a click opens. Null when it tells of several. */
  alert: Alert | null;
  body: string;
  title: string;
}

/** What to show for due alerts. The missed ones share one notice, so waking a computer brings no pile. */
export function alertNotices(
  alerts: Alert[],
  now: Temporal.ZonedDateTime
): AlertNotice[] {
  const today = now.toPlainDate();
  const startOf = ({ startsAt }: Alert) =>
    Temporal.Instant.fromEpochMilliseconds(startsAt).toZonedDateTimeISO(
      now.timeZoneId
    );
  const one = (alert: Alert): AlertNotice => {
    const minutes = Math.round(
      (alert.startsAt - now.epochMilliseconds) / 60_000
    );
    return {
      alert,
      body: [
        minutes > 0 && minutes < 24 * 60 && `In ${formatDuration(minutes)}`,
        formatScheduledAt(startOf(alert), today),
        alert.location,
      ]
        .filter(Boolean)
        .join(" · "),
      title: alert.title,
    };
  };
  const missed = alerts.filter(
    ({ at }) => now.epochMilliseconds - at > MISSED_AFTER
  );
  if (missed.length < 2) {
    return alerts.map(one);
  }
  const areToday = missed.every((alert) =>
    startOf(alert).toPlainDate().equals(today)
  );
  return [
    {
      alert: null,
      body: [...missed]
        .sort((a, b) => a.startsAt - b.startsAt)
        .map(
          (alert) =>
            `${formatScheduledAt(startOf(alert), today)} ${alert.title}`
        )
        .join("\n"),
      title: `${missed.length} events ${areToday ? "today" : "coming up"}`,
    },
    ...alerts.filter((alert) => !missed.includes(alert)).map(one),
  ];
}

/** A sleeping computer stops timers, so the clock looks at the time at least this often. */
const LOOK_EVERY = 60_000;

/** Tells alerts as they come due, until stopped. */
export function startAlertClock({
  alerts,
  tell,
  toldUpTo,
}: {
  alerts: Alert[];
  /**
   * Alerts count as told once they're handed over, so no second tab tells
   * them. A page that goes away before it did calls `giveBack`: the next one
   * tells them then.
   */
  tell: (due: Alert[], giveBack: () => void) => void;
  /** Kept on the device, so starting again repeats none and skips none. */
  toldUpTo: { read: () => number; save: (time: number) => void };
}) {
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    const now = Date.now();
    const due = dueAlerts(alerts, toldUpTo.read(), now);
    toldUpTo.save(now);
    if (due.length > 0) {
      const before = Math.min(...due.map(({ at }) => at)) - 1;
      tell(due, () => toldUpTo.save(Math.min(before, toldUpTo.read())));
    }
    const next =
      alerts.find(({ at }) => at > now)?.at ?? Number.POSITIVE_INFINITY;
    timer = setTimeout(look, Math.min(LOOK_EVERY, next - now));
  };
  look();
  return () => clearTimeout(timer);
}
