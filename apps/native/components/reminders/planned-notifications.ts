import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type { Calendar } from "@kompose/google-cal/schema";
import type { GoogleEventWithSource } from "@kompose/state/atoms/google-data";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";
import { eventAlertMinutes } from "@/components/reminders/event-alerts";
import type { ReminderSettings } from "@/components/reminders/reminder-settings";
import { taskAlertMinutes } from "@/components/reminders/task-alerts";
import { formatDayLabel, formatPlainTime } from "@/lib/time-format";

/** iOS keeps this many pending local notifications and drops the rest. */
const MAX_PENDING = 64;
/**
 * How far ahead notifications are planned: as far as the events read for
 * them reach, so a later task never takes the place of an earlier event.
 */
export const PLAN_DAYS = 28;

/**
 * What a notification is about, and so what a tap on it opens. It is kept
 * in the notification and read back when it is tapped.
 */
export const notificationTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("task"),
    /** When the task starts, in milliseconds since the epoch. */
    startsAt: z.number(),
    taskId: z.string(),
  }),
  // One task, on the day it is due.
  z.object({ kind: z.literal("due"), taskId: z.string() }),
  // Several tasks due the same day.
  z.object({ kind: z.literal("dueList") }),
  z.object({
    accountId: z.string(),
    calendarId: z.string(),
    /** The day the event starts, which the calendar shows under its page. */
    date: z.string(),
    eventId: z.string(),
    kind: z.literal("event"),
  }),
]);

export type NotificationTarget = z.infer<typeof notificationTargetSchema>;

export interface PlannedNotification {
  body: string;
  /** When it shows, in milliseconds since the epoch. */
  fireAt: number;
  /**
   * The same for the same task's start, the same task's or day's due
   * date, or the same alert of the same event.
   */
  id: string;
  target: NotificationTarget;
  title: string;
}

/** The parts of a task its reminder is made from. */
type ReminderTask = Pick<
  TaskSelectDecoded,
  "alert" | "dueDate" | "id" | "startDate" | "startTime" | "status" | "title"
>;

/** A calendar, as far as its events' alerts need it. */
interface ReminderCalendar {
  accountId: string;
  calendar: Pick<Calendar, "defaultReminders" | "id">;
}

/**
 * When the thing starts, as read when the notification shows: the time
 * alone on its own day, with the day ahead of it otherwise.
 */
function whenLabel(
  start: Temporal.ZonedDateTime,
  shownAt: Temporal.ZonedDateTime,
  allDay: boolean
): string {
  const day = start.toPlainDate();
  const shownOn = shownAt.toPlainDate();
  if (allDay) {
    return formatDayLabel(day, shownOn);
  }
  const time = formatPlainTime(start.toPlainTime());
  return day.equals(shownOn)
    ? time
    : `${formatDayLabel(day, shownOn)}, ${time}`;
}

/**
 * The start of `moment`'s minute. The app shows a time to the minute, so a
 * time stored with seconds (a task made over the API can have them) would
 * otherwise notify that many seconds after the minute it shows.
 */
function onTheMinute(moment: Temporal.ZonedDateTime) {
  return moment.round({ roundingMode: "floor", smallestUnit: "minute" });
}

/**
 * A reminder for each task still to do that has a start time, as long
 * before it as the task's own alert says, or `defaultLeadMinutes`.
 */
function taskNotifications(
  tasks: ReminderTask[],
  defaultLeadMinutes: number,
  timeZone: string
): PlannedNotification[] {
  return tasks.flatMap((task) => {
    const leadMinutes = taskAlertMinutes(task.alert, defaultLeadMinutes);
    if (
      task.status === "done" ||
      leadMinutes === null ||
      !(task.startDate && task.startTime)
    ) {
      return [];
    }
    // A task's time is a time on the wall, wherever the phone is.
    const start = task.startDate.toZonedDateTime({
      plainTime: task.startTime,
      timeZone,
    });
    const shownAt = onTheMinute(start.subtract({ minutes: leadMinutes }));
    return [
      {
        body: whenLabel(start, shownAt, false),
        fireAt: shownAt.epochMilliseconds,
        id: `task:${task.id}`,
        target: {
          kind: "task",
          startsAt: start.epochMilliseconds,
          taskId: task.id,
        },
        title: task.title,
      },
    ];
  });
}

/** A day's due tasks are told of one by one up to this many. */
const MAX_DUE_EACH = 3;

/**
 * At `time` on each day a task still to do is due: a notification for each
 * task, or one for the day when more than a few are due, so the morning
 * brings one alert and not a pile of them.
 */
function dueNotifications(
  tasks: ReminderTask[],
  time: Temporal.PlainTime,
  timeZone: string
): PlannedNotification[] {
  const dueOn = new Map<string, ReminderTask[]>();
  for (const task of tasks) {
    if (task.status !== "done" && task.dueDate) {
      const date = task.dueDate.toString();
      dueOn.set(date, [...(dueOn.get(date) ?? []), task]);
    }
  }
  return [...dueOn].flatMap(([date, due]) => {
    const fireAt = Temporal.PlainDate.from(date).toZonedDateTime({
      plainTime: time,
      timeZone,
    }).epochMilliseconds;
    if (due.length <= MAX_DUE_EACH) {
      return due.map(
        (task): PlannedNotification => ({
          body: "Due today",
          fireAt,
          id: `due:${task.id}`,
          target: { kind: "due", taskId: task.id },
          title: task.title,
        })
      );
    }
    const named = due.slice(0, MAX_DUE_EACH).map((task) => task.title);
    return [
      {
        body: `${named.join(", ")} and ${due.length - named.length} more`,
        fireAt,
        id: `due:${date}`,
        target: { kind: "dueList" },
        title: `${due.length} tasks due today`,
      },
    ];
  });
}

function hasDeclined(event: GoogleEventWithSource["event"]): boolean {
  return (
    event.attendees?.some(
      (attendee) => attendee.self && attendee.responseStatus === "declined"
    ) ?? false
  );
}

/** An alert for each reminder Google lists for each event. */
function eventNotifications(
  events: GoogleEventWithSource[],
  calendars: ReminderCalendar[],
  timeZone: string
): PlannedNotification[] {
  return events.flatMap(({ accountId, calendarId, event }) => {
    if (event.status === "cancelled" || hasDeclined(event)) {
      return [];
    }
    // An all-day event starts with its day, where the phone is.
    const allDay = Boolean(event.start.date);
    let start: Temporal.ZonedDateTime;
    if (event.start.dateTime) {
      start = Temporal.Instant.from(event.start.dateTime).toZonedDateTimeISO(
        timeZone
      );
    } else if (event.start.date) {
      start = Temporal.PlainDate.from(event.start.date).toZonedDateTime(
        timeZone
      );
    } else {
      return [];
    }
    const calendar = calendars.find(
      (candidate) =>
        candidate.accountId === accountId &&
        candidate.calendar.id === calendarId
    )?.calendar;
    return eventAlertMinutes(event, calendar).map((minutes) => {
      const shownAt = onTheMinute(start.subtract({ minutes }));
      const when = whenLabel(start, shownAt, allDay);
      return {
        body: event.location ? `${when} · ${event.location}` : when,
        fireAt: shownAt.epochMilliseconds,
        id: `event:${accountId}:${calendarId}:${event.id}:${minutes}`,
        target: {
          accountId,
          calendarId,
          date: start.toPlainDate().toString(),
          eventId: event.id,
          kind: "event",
        },
        title: event.summary || "(No title)",
      };
    });
  });
}

/**
 * The notifications the phone should have pending: the next ones of every
 * kind together over the next four weeks, soonest first, as many as iOS
 * keeps. Everything it depends on comes in, so the same tasks,
 * events and settings give the same list.
 */
export function plannedNotifications({
  calendars,
  events,
  now,
  settings,
  tasks,
  timeZone,
}: {
  calendars: ReminderCalendar[];
  events: GoogleEventWithSource[];
  now: Temporal.Instant;
  settings: ReminderSettings;
  tasks: ReminderTask[];
  /** The phone's time zone. */
  timeZone: string;
}): PlannedNotification[] {
  const from = now.epochMilliseconds;
  const until = now
    .toZonedDateTimeISO(timeZone)
    .add({ days: PLAN_DAYS }).epochMilliseconds;
  return [
    ...(settings.taskReminders
      ? taskNotifications(tasks, settings.taskLeadMinutes, timeZone)
      : []),
    ...(settings.dueAlerts
      ? dueNotifications(
          tasks,
          Temporal.PlainTime.from(settings.dueAlertTime),
          timeZone
        )
      : []),
    ...(settings.eventAlerts
      ? eventNotifications(events, calendars, timeZone)
      : []),
  ]
    .filter(({ fireAt }) => fireAt > from && fireAt <= until)
    .sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id))
    .slice(0, MAX_PENDING);
}

/** A notification iOS has pending, as far as the plan is compared with it. */
export interface PendingNotification {
  body: string | null;
  fireAt: unknown;
  id: string;
  title: string | null;
}

/**
 * What to change so that the pending notifications are the planned ones.
 * Scheduling under an id that is pending replaces that notification.
 */
export function notificationChanges(
  planned: PlannedNotification[],
  pending: PendingNotification[]
): { cancel: string[]; schedule: PlannedNotification[] } {
  const plannedIds = new Set(planned.map(({ id }) => id));
  const pendingById = new Map(pending.map((each) => [each.id, each]));
  return {
    cancel: pending.flatMap(({ id }) => (plannedIds.has(id) ? [] : [id])),
    schedule: planned.filter((each) => {
      const current = pendingById.get(each.id);
      return !(
        current &&
        current.fireAt === each.fireAt &&
        current.title === each.title &&
        current.body === each.body
      );
    }),
  };
}
