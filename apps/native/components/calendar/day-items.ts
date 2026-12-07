import type { Activity } from "@kompose/api/routers/days/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { pluginName } from "@kompose/plugins";
import type { WorkoutActivity } from "@kompose/state/atoms/day-data";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "@kompose/state/atoms/google-data";
import { Temporal } from "temporal-polyfill";

/** A task's shortest length on the grid, in minutes. */
const MIN_TASK_MINUTES = 15;

export interface GoogleEventSource {
  /** Its calendar's Google access role, once the calendars have loaded. */
  accessRole: string | null;
  accountId: string;
  calendarBackgroundColor: string | null;
  calendarColorId: string | null;
  calendarForegroundColor: string | null;
  calendarId: string;
  event: GoogleEvent;
}

/** The part of a timed item on one day, for layout. */
export interface DaySegment {
  segmentEnd: Temporal.ZonedDateTime;
  segmentStart: Temporal.ZonedDateTime;
}

/** Real start and end (for text and editing) plus the part on one day. */
export interface PositionedGoogleEvent extends DaySegment {
  end: Temporal.ZonedDateTime;
  source: GoogleEventSource;
  start: Temporal.ZonedDateTime;
}

export interface TaskSegment extends DaySegment {
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
  task: TaskSelectDecoded;
}

export interface AllDayGoogleEvent {
  date: Temporal.PlainDate;
  source: GoogleEventSource;
}

/** A task with a day and no time, which the all-day row shows that day. */
export interface AllDayTask {
  date: Temporal.PlainDate;
  task: TaskSelectDecoded;
}

/** What the all-day row has a bar for. */
export type AllDayItem = AllDayGoogleEvent | AllDayTask;

/** An all-day item's key, the same one its timed block has. */
export function allDayKey(item: AllDayItem): string {
  return "task" in item ? item.task.id : eventKey(item.source);
}

export interface PositionedWorkout extends DaySegment {
  details: WorkoutActivity["details"];
  /** The whole workout's end, for its time text. */
  end: Temporal.ZonedDateTime;
  id: string;
  /** The name of the plugin that recorded it, such as "WHOOP". */
  source: string;
  start: Temporal.ZonedDateTime;
  /** The provider's name for it, such as its sport. */
  title: string | null;
}

/** The part of a sleep on one day, for its band behind the day's blocks. */
export interface SleepSegment extends DaySegment {
  /** Time asleep; null until the provider scores the sleep. */
  asleepMinutes: number | null;
  /** The whole sleep's end, for its label. */
  end: Temporal.ZonedDateTime;
  id: string;
  isNap: boolean;
  start: Temporal.ZonedDateTime;
}

/** Items by day; keys are dates in YYYY-MM-DD format. */
export type ByDay<T> = Map<string, T[]>;

/** One thing on a day, of any kind. */
export type DayItem =
  | { item: AllDayGoogleEvent; type: "allDay" }
  | { item: AllDayTask; type: "allDayTask" }
  | { item: PositionedGoogleEvent; type: "event" }
  | { item: TaskSegment; type: "task" }
  | { item: PositionedWorkout; type: "workout" };

/** Everything loaded, by day. */
export interface ItemsByDay {
  allDay: ByDay<AllDayGoogleEvent>;
  allDayTasks: ByDay<AllDayTask>;
  tasks: ByDay<TaskSegment>;
  timed: ByDay<PositionedGoogleEvent>;
  workouts: ByDay<PositionedWorkout>;
}

export function eventKey({ accountId, calendarId, event }: GoogleEventSource) {
  return `${accountId}-${calendarId}-${event.id}`;
}

export function minutesFromMidnight(zdt: Temporal.ZonedDateTime): number {
  return zdt.hour * 60 + zdt.minute;
}

/** A segment's end in minutes from its day's midnight; 1440 at midnight. */
export function segmentEndMinutes({
  segmentEnd,
  segmentStart,
}: DaySegment): number {
  return segmentEnd.toPlainDate().equals(segmentStart.toPlainDate())
    ? minutesFromMidnight(segmentEnd)
    : 24 * 60;
}

/**
 * The part of [start, end) on `day`, or null when it doesn't touch that day,
 * so an overnight item shows on both days. A zero-length item (Google allows
 * one) is a point on its start's day, midnight included.
 */
function daySegment(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  day: Temporal.PlainDate,
  timeZone: string
): DaySegment | null {
  const { compare } = Temporal.ZonedDateTime;
  const dayStart = day.toZonedDateTime({ timeZone });
  const dayEnd = dayStart.add({ days: 1 });
  const point = compare(start, end) === 0;
  const endsBefore = point
    ? compare(start, dayStart) < 0
    : compare(end, dayStart) <= 0;
  if (endsBefore || compare(start, dayEnd) >= 0) {
    return null;
  }
  return {
    segmentEnd: compare(end, dayEnd) > 0 ? dayEnd : end,
    segmentStart: compare(start, dayStart) < 0 ? dayStart : start,
  };
}

function addToDay<T>(byDay: ByDay<T>, day: Temporal.PlainDate, item: T) {
  const key = day.toString();
  const items = byDay.get(key);
  if (items) {
    items.push(item);
  } else {
    byDay.set(key, [item]);
  }
}

/** `item` on every day [start, end) touches, each with its part on that day. */
function daySegments<
  T extends { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
>(item: T, timeZone: string): [Temporal.PlainDate, T & DaySegment][] {
  const days: [Temporal.PlainDate, T & DaySegment][] = [];
  for (let day = item.start.toPlainDate(); ; day = day.add({ days: 1 })) {
    const segment = daySegment(item.start, item.end, day, timeZone);
    if (!segment) {
      return days;
    }
    days.push([day, { ...item, ...segment }]);
  }
}

function zoned(instant: string, timeZone: string) {
  return Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone);
}

/** An event with what the grid needs of its calendar, when that has loaded. */
function eventSource(
  event: GoogleEventWithSource,
  calendar: CalendarWithSource["calendar"] | undefined
): GoogleEventSource {
  return {
    accessRole: calendar?.accessRole ?? null,
    accountId: event.accountId,
    calendarBackgroundColor: calendar?.backgroundColor ?? null,
    calendarColorId: calendar?.colorId ?? null,
    calendarForegroundColor: calendar?.foregroundColor ?? null,
    calendarId: event.calendarId,
    event: event.event,
  };
}

/**
 * Every loaded Google event under each day it is on, timed and all-day
 * apart. Each event is read once however far the calendar is paged.
 */
export function googleEventsByDay(
  events: GoogleEventWithSource[],
  calendars: CalendarWithSource[],
  timeZone: string
): { allDay: ByDay<AllDayGoogleEvent>; timed: ByDay<PositionedGoogleEvent> } {
  const calendarByKey = new Map(
    calendars.map(({ accountId, calendar }) => [
      `${accountId}:${calendar.id}`,
      calendar,
    ])
  );
  const allDay: ByDay<AllDayGoogleEvent> = new Map();
  const timed: ByDay<PositionedGoogleEvent> = new Map();

  for (const { accountId, calendarId, event } of events) {
    const source = eventSource(
      { accountId, calendarId, event },
      calendarByKey.get(`${accountId}:${calendarId}`)
    );
    const startDateTime = event.start.dateTime;
    const endDateTime = event.end.dateTime;

    if (event.start.date && !startDateTime && !endDateTime) {
      // End dates are exclusive: a trip from the 11th to the 13th shows
      // on the 11th and 12th.
      const date = Temporal.PlainDate.from(event.start.date);
      const endDate = event.end.date
        ? Temporal.PlainDate.from(event.end.date)
        : date.add({ days: 1 });
      for (
        let day = date;
        Temporal.PlainDate.compare(day, endDate) < 0;
        day = day.add({ days: 1 })
      ) {
        addToDay(allDay, day, { date, source });
      }
      continue;
    }
    if (!(startDateTime && endDateTime)) {
      continue;
    }
    try {
      const start = zoned(startDateTime, timeZone);
      const end = zoned(endDateTime, timeZone);
      for (const [day, part] of daySegments({ end, source, start }, timeZone)) {
        addToDay(timed, day, part);
      }
    } catch {
      // Skip unparseable events.
    }
  }

  return { allDay, timed };
}

/** How long a task's block is: its length, and never under 15 minutes. */
export function taskMinutes(task: TaskSelectDecoded): number {
  return Math.max(MIN_TASK_MINUTES, task.durationMinutes);
}

/**
 * Each task with a time under every day it is on (`timed`), and each with
 * a day and no time under that day (`allDay`), the open ones first.
 */
export function tasksByDay(
  tasks: TaskSelectDecoded[],
  timeZone: string
): { allDay: ByDay<AllDayTask>; timed: ByDay<TaskSegment> } {
  const byDay: ByDay<TaskSegment> = new Map();
  const allDay: ByDay<AllDayTask> = new Map();
  const doneLast = [...tasks].sort(
    (a, b) => Number(a.status === "done") - Number(b.status === "done")
  );
  for (const task of doneLast) {
    if (!task.startDate) {
      continue;
    }
    if (!task.startTime) {
      addToDay(allDay, task.startDate, { date: task.startDate, task });
      continue;
    }
    const start = task.startDate.toZonedDateTime({
      plainTime: task.startTime,
      timeZone,
    });
    const end = start.add({ minutes: taskMinutes(task) });
    for (const [day, part] of daySegments({ end, start, task }, timeZone)) {
      addToDay(byDay, day, part);
    }
  }
  return { allDay, timed: byDay };
}

/**
 * Each workout under every day it is on, so an overnight workout shows on
 * both days with its real times.
 */
export function workoutSegmentsByDay(
  workouts: WorkoutActivity[],
  timeZone: string
): ByDay<PositionedWorkout> {
  const byDay: ByDay<PositionedWorkout> = new Map();
  for (const workout of workouts) {
    const item = {
      details: workout.details,
      end: zoned(workout.endAt, timeZone),
      id: workout.id,
      source: pluginName(workout.pluginId),
      start: zoned(workout.startAt, timeZone),
      title: workout.title,
    };
    for (const [day, part] of daySegments(item, timeZone)) {
      addToDay(byDay, day, part);
    }
  }
  return byDay;
}

/** Each sleep under every day it is on: a night's sleep is on two. */
export function sleepSegmentsByDay(
  sleeps: Extract<Activity, { kind: "sleep" }>[],
  timeZone: string
): ByDay<SleepSegment> {
  const byDay: ByDay<SleepSegment> = new Map();
  for (const sleep of sleeps) {
    const item = {
      asleepMinutes: sleep.details.asleepMinutes,
      end: zoned(sleep.endAt, timeZone),
      id: sleep.id,
      isNap: sleep.details.nap,
      start: zoned(sleep.startAt, timeZone),
    };
    for (const [day, part] of daySegments(item, timeZone)) {
      addToDay(byDay, day, part);
    }
  }
  return byDay;
}

/**
 * A day's items in the order a list shows them: the all-day events, the
 * tasks with no time, then the rest by the time their part of the day
 * starts, a shorter one first.
 */
export function dayItemsInOrder(day: string, items: ItemsByDay): DayItem[] {
  const timed: Extract<DayItem, { item: DaySegment }>[] = [
    ...(items.timed.get(day) ?? []).map((item) => ({
      item,
      type: "event" as const,
    })),
    ...(items.tasks.get(day) ?? []).map((item) => ({
      item,
      type: "task" as const,
    })),
    ...(items.workouts.get(day) ?? []).map((item) => ({
      item,
      type: "workout" as const,
    })),
  ];
  const { compare } = Temporal.ZonedDateTime;
  return [
    ...(items.allDay.get(day) ?? []).map((item) => ({
      item,
      type: "allDay" as const,
    })),
    ...(items.allDayTasks.get(day) ?? []).map((item) => ({
      item,
      type: "allDayTask" as const,
    })),
    ...timed.sort(
      (a, b) =>
        compare(a.item.segmentStart, b.item.segmentStart) ||
        compare(a.item.segmentEnd, b.item.segmentEnd)
    ),
  ];
}
