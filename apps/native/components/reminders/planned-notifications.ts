import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type { Calendar } from "@kompose/google-cal/schema";
import type { GoogleEventWithSource } from "@kompose/state/atoms/google-data";
import { eventReply } from "@kompose/state/google-event-guests";
import { eventTitle } from "@kompose/state/google-event-title";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";
import { eventAlertMinutes } from "@/components/reminders/event-alerts";
import type { ReminderSettings } from "@/components/reminders/reminder-settings";
import { taskAlertMinutes } from "@/components/reminders/task-alerts";
import { formatDayLabel, formatPlainTime } from "@/lib/time-format";

/** iOS keeps this many pending local notifications and drops the rest. */
const MAX_PENDING = 64;
/**
 * As far as the events read for them reach, so a later task never takes the
 * place of an earlier event.
 */
export const PLAN_DAYS = 28;

export const notificationTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("task"),
    /** When the task starts, in milliseconds since the epoch. */
    startsAt: z.number(),
    taskId: z.string(),
  }),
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
  id: string;
  target: NotificationTarget;
  title: string;
}

type ReminderTask = Pick<
  TaskSelectDecoded,
  "alert" | "id" | "startDate" | "startTime" | "status" | "title"
>;

interface ReminderCalendar {
  accountId: string;
  calendar: Pick<Calendar, "defaultReminders" | "id">;
}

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
 * A time stored with seconds (a task made over the API can have them) would
 * otherwise notify that many seconds after the minute the app shows.
 */
function onTheMinute(moment: Temporal.ZonedDateTime) {
  return moment.round({ roundingMode: "floor", smallestUnit: "minute" });
}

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

function eventNotifications(
  events: GoogleEventWithSource[],
  calendars: ReminderCalendar[],
  timeZone: string
): PlannedNotification[] {
  return events.flatMap(({ accountId, calendarId, event }) => {
    if (event.status === "cancelled" || eventReply(event) === "declined") {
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
        title: eventTitle(event),
      };
    });
  });
}

/** Everything it depends on comes in, so the same tasks, events and settings give the same list. */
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
    ...(settings.eventAlerts
      ? eventNotifications(events, calendars, timeZone)
      : []),
  ]
    .filter(({ fireAt }) => fireAt > from && fireAt <= until)
    .sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id))
    .slice(0, MAX_PENDING);
}

export interface PendingNotification {
  body: string | null;
  fireAt: unknown;
  id: string;
  title: string | null;
}

/** Scheduling under an id that is pending replaces that notification. */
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
