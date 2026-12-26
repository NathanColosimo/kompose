import type { Activity } from "@kompose/api/routers/days/contract";
import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import { googleEventSpan } from "@kompose/google-cal/event-span";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import type { WorkoutActivity } from "./atoms/day-data";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "./atoms/google-data";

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
  /** The block it draws; null for the slot of a task with no blocks. */
  block: TaskBlock | null;
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
  task: Task;
}

export interface AllDayGoogleEvent {
  date: Temporal.PlainDate;
  source: GoogleEventSource;
}

/** A task with a day and no time, which the all-day row shows that day. */
export interface AllDayTask {
  date: Temporal.PlainDate;
  task: Task;
}

export type AllDayItem = AllDayGoogleEvent | AllDayTask;

/** An all-day item's key, the same one its timed block has. */
export function allDayKey(item: AllDayItem): string {
  return "task" in item ? item.task.id : eventKey(item.source);
}

export interface PositionedWorkout extends DaySegment {
  details: WorkoutActivity["details"];
  end: Temporal.ZonedDateTime;
  id: string;
  pluginId: WorkoutActivity["pluginId"];
  start: Temporal.ZonedDateTime;
  /** The provider's name for it, such as its sport. */
  title: string | null;
}

export interface SleepSegment extends DaySegment {
  /** Time asleep; null until the provider scores the sleep. */
  asleepMinutes: number | null;
  end: Temporal.ZonedDateTime;
  id: string;
  isNap: boolean;
  start: Temporal.ZonedDateTime;
}

/** Items by day; keys are dates in YYYY-MM-DD format. */
export type ByDay<T> = Map<string, T[]>;

export type DayItem =
  | { item: AllDayGoogleEvent; type: "allDay" }
  | { item: AllDayTask; type: "allDayTask" }
  | { item: PositionedGoogleEvent; type: "event" }
  | { item: TaskSegment; type: "task" }
  | { item: PositionedWorkout; type: "workout" };

export interface ItemsByDay {
  allDay: ByDay<AllDayGoogleEvent>;
  allDayTasks: ByDay<AllDayTask>;
  tasks: ByDay<TaskSegment>;
  timed: ByDay<PositionedGoogleEvent>;
  workouts: ByDay<PositionedWorkout>;
}

export function eventKey({
  accountId,
  calendarId,
  event,
}: GoogleEventWithSource) {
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
 * The part of [start, end) on `day`, or null. A zero-length item (Google
 * allows one) is a point on its start's day, midnight included.
 */
export function daySegment(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  day: Temporal.PlainDate,
  timeZone: string
): DaySegment | null {
  const { compare } = Temporal.ZonedDateTime;
  const dayStart = day.toZonedDateTime({ timeZone });
  const dayEnd = day.add({ days: 1 }).toZonedDateTime({ timeZone });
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

function addSegments<
  T extends { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
>(byDay: ByDay<T & DaySegment>, item: T, timeZone: string) {
  for (let day = item.start.toPlainDate(); ; day = day.add({ days: 1 })) {
    const segment = daySegment(item.start, item.end, day, timeZone);
    if (!segment) {
      return;
    }
    addToDay(byDay, day, { ...item, ...segment });
    // Check the date too. A day whose midnight the clocks skip runs into the
    // next day, so an item that ends in the overlap is on both.
    if (segment.segmentEnd === item.end && day.equals(item.end.toPlainDate())) {
      return;
    }
  }
}

function addAll<T>(byDay: ByDay<T>, placed: ByDay<T>) {
  for (const [day, items] of placed) {
    // A copy: the placed lists are kept for the next grouping.
    const dayItems = byDay.get(day);
    if (dayItems) {
      dayItems.push(...items);
    } else {
      byDay.set(day, [...items]);
    }
  }
}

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

/** One event's items by day. */
interface PlacedEvent {
  allDay: ByDay<AllDayGoogleEvent>;
  calendar: CalendarWithSource["calendar"] | undefined;
  timed: ByDay<PositionedGoogleEvent>;
  timeZone: string;
}

/**
 * Each event is placed once. Paging changes which months are loaded, and
 * placing every event again gave every day new items, so each drawn day was
 * drawn again (`DayColumn` compares its items one by one).
 */
const placedEvents = new WeakMap<GoogleEvent, PlacedEvent>();

function placeEvent(
  { accountId, calendarId, event }: GoogleEventWithSource,
  calendar: CalendarWithSource["calendar"] | undefined,
  timeZone: string
): PlacedEvent {
  const cached = placedEvents.get(event);
  if (cached && cached.calendar === calendar && cached.timeZone === timeZone) {
    return cached;
  }
  const placed: PlacedEvent = {
    allDay: new Map(),
    calendar,
    timed: new Map(),
    timeZone,
  };
  placedEvents.set(event, placed);
  const source = eventSource({ accountId, calendarId, event }, calendar);
  const span = googleEventSpan(event, timeZone);
  if (span?.allDay) {
    for (
      let day = span.start;
      Temporal.PlainDate.compare(day, span.end) < 0;
      day = day.add({ days: 1 })
    ) {
      addToDay(placed.allDay, day, { date: span.start, source });
    }
  } else if (span) {
    addSegments(
      placed.timed,
      { end: span.end, source, start: span.start },
      timeZone
    );
  }
  return placed;
}

export function googleEventsByDay(
  listed: GoogleEventWithSource[],
  calendars: CalendarWithSource[],
  timeZone: string
): { allDay: ByDay<AllDayGoogleEvent>; timed: ByDay<PositionedGoogleEvent> } {
  // By key: a save can change the order Google lists them in.
  const events = [...listed].sort((a, b) =>
    eventKey(a) < eventKey(b) ? -1 : 1
  );
  const calendarByKey = new Map(
    calendars.map(({ accountId, calendar }) => [
      `${accountId}:${calendar.id}`,
      calendar,
    ])
  );
  const allDay: ByDay<AllDayGoogleEvent> = new Map();
  const timed: ByDay<PositionedGoogleEvent> = new Map();
  for (const event of events) {
    const placed = placeEvent(
      event,
      calendarByKey.get(`${event.accountId}:${event.calendarId}`),
      timeZone
    );
    addAll(allDay, placed.allDay);
    addAll(timed, placed.timed);
  }
  return { allDay, timed };
}

export function taskMinutes(task: Task): number {
  return Math.max(MIN_TASK_MINUTES, task.durationMinutes);
}

/** Where a timed task is drawn: each of its blocks, or its own slot. */
export function taskSlots({
  blocks,
  durationMinutes,
  startDate,
  startTime,
}: Pick<Task, "blocks" | "durationMinutes" | "startDate" | "startTime">) {
  if (blocks.length > 0) {
    return blocks.map((block) => ({ ...block, block }));
  }
  return startDate && startTime
    ? [{ block: null, durationMinutes, startDate, startTime }]
    : [];
}

/** As `placedEvents`: a change to one task leaves the others' items. */
const placedTasks = new WeakMap<
  Task,
  { timed: ByDay<TaskSegment>; timeZone: string }
>();

/** The open ones first. */
export function tasksByDay(
  tasks: Task[],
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
    const placed = placedTasks.get(task);
    if (placed?.timeZone === timeZone) {
      addAll(byDay, placed.timed);
      continue;
    }
    const timed: ByDay<TaskSegment> = new Map();
    for (const { block, ...slot } of taskSlots(task)) {
      const start = slot.startDate.toZonedDateTime({
        plainTime: slot.startTime,
        timeZone,
      });
      // Both grids apply a minimum height. Overflow needs the actual end
      // to avoid resuming an expired task or spilling it into tomorrow.
      const end = start.add({ minutes: slot.durationMinutes });
      addSegments(timed, { block, end, start, task }, timeZone);
    }
    placedTasks.set(task, { timed, timeZone });
    addAll(byDay, timed);
  }
  return { allDay, timed: byDay };
}

export function workoutSegmentsByDay(
  workouts: WorkoutActivity[],
  timeZone: string
): ByDay<PositionedWorkout> {
  const byDay: ByDay<PositionedWorkout> = new Map();
  for (const workout of workouts) {
    const item = {
      details: workout.details,
      end: workout.endAt.toZonedDateTimeISO(timeZone),
      id: workout.id,
      pluginId: workout.pluginId,
      start: workout.startAt.toZonedDateTimeISO(timeZone),
      title: workout.title,
    };
    addSegments(byDay, item, timeZone);
  }
  return byDay;
}

export function sleepSegmentsByDay(
  sleeps: Extract<Activity, { kind: "sleep" }>[],
  timeZone: string
): ByDay<SleepSegment> {
  const byDay: ByDay<SleepSegment> = new Map();
  for (const sleep of sleeps) {
    const item = {
      asleepMinutes: sleep.details.asleepMinutes,
      end: sleep.endAt.toZonedDateTimeISO(timeZone),
      id: sleep.id,
      isNap: sleep.details.nap,
      start: sleep.startAt.toZonedDateTimeISO(timeZone),
    };
    addSegments(byDay, item, timeZone);
  }
  return byDay;
}

/**
 * The order a list shows them in: all-day events, tasks with no time, then
 * the rest by when their part of the day starts, a shorter one first.
 */
export function dayItemsInOrder(day: string, items: ItemsByDay): DayItem[] {
  const typed = <Type extends DayItem["type"], Item>(
    type: Type,
    byDay: ByDay<Item>
  ) => (byDay.get(day) ?? []).map((item) => ({ item, type }));
  const timed: Extract<DayItem, { item: DaySegment }>[] = [
    ...typed("event", items.timed),
    ...typed("task", items.tasks),
    ...typed("workout", items.workouts),
  ];
  const { compare } = Temporal.ZonedDateTime;
  return [
    ...typed("allDay", items.allDay),
    ...typed("allDayTask", items.allDayTasks),
    ...timed.sort(
      (a, b) =>
        compare(a.item.segmentStart, b.item.segmentStart) ||
        compare(a.item.segmentEnd, b.item.segmentEnd)
    ),
  ];
}
