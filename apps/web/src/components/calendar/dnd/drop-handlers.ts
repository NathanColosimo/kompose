import type { Task, UpdateScope } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { canSplitGoogleSeries } from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import {
  eventSaveDescription,
  eventSaveDisabledScopes,
} from "@kompose/state/recurrence-scope-options";
import { Temporal } from "temporal-polyfill";
import { saveFacts } from "../events/event-edit-utils";
import {
  durationInMinutes,
  edgeDay,
  MINUTES_STEP,
  resizedRange,
} from "./helpers";
import type { Landing } from "./moving-item";
import type {
  ActiveGoogleEventData,
  DayRange,
  DragData,
  MonthDayDropData,
  TimeRange,
} from "./types";

export interface TaskDropUpdate {
  id: string;
  offersUndo: true;
  scope: UpdateScope;
  task: {
    /** Only a resize sets the length of following occurrences. */
    durationMinutes?: number;
    startDate: Temporal.PlainDate;
    startTime: Temporal.PlainTime | null;
  };
}

/**
 * A move to a time, or to a day without one. A drop back where the task
 * already was changes nothing, so it returns null.
 */
export function buildTaskMoveUpdate(
  task: Task,
  to: Temporal.ZonedDateTime | Temporal.PlainDate
): TaskDropUpdate | null {
  const isDay = to instanceof Temporal.PlainDate;
  const startDate = isDay ? to : to.toPlainDate();
  const startTime = isDay ? null : to.toPlainTime();
  if (
    task.startDate?.equals(startDate) &&
    (startTime ? task.startTime?.equals(startTime) : !task.startTime)
  ) {
    return null;
  }
  return {
    id: task.id,
    offersUndo: true,
    // Default scope; CalendarDndProvider asks for scope on recurring tasks.
    scope: "this",
    task: { startDate, startTime },
  };
}

/** Tasks one after another from `start`, each from the next slot line. */
export function oneAfterAnother(tasks: Task[], start: Temporal.ZonedDateTime) {
  let next = start;
  return tasks.map((task) => {
    const range: TimeRange = {
      end: next.add({ minutes: task.durationMinutes }),
      start: next,
    };
    const slots = Math.ceil(task.durationMinutes / MINUTES_STEP);
    next = next.add({ minutes: slots * MINUTES_STEP });
    return { ...range, task };
  });
}

/** The tasks that a drop of several moves, each as it will be. */
export function movedTogether(
  tasks: Task[],
  landing: Landing,
  timeZone: string
): Task[] {
  const drops =
    "start" in landing
      ? oneAfterAnother(tasks, landing.start)
      : tasks.map((task) => ({
          start:
            landing.type === "own-times" && task.startTime
              ? landing.first.toZonedDateTime({
                  plainTime: task.startTime,
                  timeZone,
                })
              : landing.first,
          task,
        }));
  return drops.flatMap(({ start, task }) => {
    const update = buildTaskMoveUpdate(task, start);
    return update ? [{ ...task, ...update.task }] : [];
  });
}

/**
 * A drop on the sidebar's list: Today's day without a time, or no day for
 * any other list. A task already there returns null, as a save would still
 * move it to the top of the Inbox.
 */
export function buildTaskUnscheduleUpdate(
  task: Task,
  startDate: Temporal.PlainDate | null
) {
  const sameDay =
    startDate === null
      ? task.startDate === null
      : Boolean(task.startDate?.equals(startDate));
  if (sameDay && task.startTime === null) {
    return null;
  }
  return {
    id: task.id,
    offersUndo: true,
    // Just this occurrence.
    scope: "this" as const,
    task: {
      durationMinutes: task.durationMinutes,
      startDate,
      startTime: null,
    },
  };
}

export function buildTaskResizeUpdate(
  { task, ...from }: Extract<DragData, { type: "task-resize" }>,
  { end, start }: TimeRange
): TaskDropUpdate | null {
  if (start.equals(from.start) && end.equals(from.end)) {
    return null;
  }
  return {
    id: task.id,
    offersUndo: true,
    scope: "this",
    task: {
      durationMinutes: durationInMinutes(start, end),
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
  };
}

/** Keep the UTC offset but omit Temporal annotations that Google does not accept. */
function toGoogleDateTime(dateTime: Temporal.ZonedDateTime): string {
  return dateTime.toString({
    calendarName: "never",
    timeZoneName: "never",
  });
}

/** The server updates the master for "all", and for "following" on the
 * first occurrence. That update preserves both the date and the all-day kind. */
export function googleDropScopes(
  event: GoogleEvent,
  edited: GoogleEvent,
  series: { data?: GoogleEvent; ruleReady: boolean; ruleFailed: boolean },
  timeZone: string
) {
  const changes = {
    ...saveFacts({ edited, event, timeZone }),
    calendarMoved: false,
    patternChanged: false,
    seriesRuleFailed: series.ruleFailed,
    seriesRuleLoaded: series.ruleReady,
  };
  const standard = {
    disabled: eventSaveDisabledScopes(changes),
    description: eventSaveDescription(changes),
  };
  const master = series.data;
  if (!(master && series.ruleReady)) {
    return standard;
  }
  const original = event.originalStartTime ?? event.start;
  // Compare the same ISO values as the server, including all-day dates.
  const instant = (start: GoogleEvent["start"]) =>
    Date.parse(start.dateTime ?? start.date ?? "");
  const first = instant(original) <= instant(master.start);
  // combineDateAndTime on the server keeps the date before the T. That
  // date can change even when the drop stays on the same displayed day.
  const seriesStart = first ? master.start : original;
  const seriesDayChanged =
    seriesStart.dateTime?.slice(0, 10) !== edited.start.dateTime?.slice(0, 10);
  const converted =
    Boolean(edited.start.date) !== Boolean(event.start.date) ||
    Boolean(edited.start.date) !== Boolean(master.start.date);
  const changesDayOrKind = changes.dateMoved || seriesDayChanged || converted;
  if (
    !(
      first ||
      canSplitGoogleSeries(
        master.recurrence,
        edited.start,
        changesDayOrKind,
        timeZone
      )
    )
  ) {
    return {
      disabled: changesDayOrKind
        ? { all: true, following: true }
        : { following: true },
      description:
        "This and following can’t preserve this repeat pattern at the new start.",
    };
  }
  if (!changesDayOrKind) {
    return standard;
  }
  return {
    disabled: { all: true, following: first },
    description: first
      ? "Only this occurrence can change. Both series options keep the first event’s date and all-day setting."
      : "Entire series keeps the original date and all-day setting.",
  };
}

type EventMove = Extract<DragData, { type: "google-event" }>;
type ItemMove = EventMove | Extract<DragData, { type: "task" }>;

function googleUpdate(
  data: ActiveGoogleEventData,
  times: Pick<GoogleEvent, "start" | "end">
): UpdateGoogleEventInput {
  const { event } = data;
  return {
    accountId: data.accountId,
    calendarId: data.calendarId,
    eventId: event.id,
    event: {
      ...event,
      start: withEditedTime(event.start, times.start),
      end: withEditedTime(event.end, times.end),
    },
  };
}

/** Shift the whole span, even when only its middle is on screen. */
export function allDayDates(data: EventMove, days: number): DayRange {
  const first = data.start.toPlainDate();
  const last = data.end.equals(data.start)
    ? first
    : edgeDay("end", data.start, data.end);
  return { first: first.add({ days }), last: last.add({ days }) };
}

export function buildAllDayUpdate(data: EventMove, { first, last }: DayRange) {
  if (data.event.start.date === first.toString()) {
    return null;
  }
  // Google ends are exclusive.
  return googleUpdate(data, {
    start: { date: first.toString() },
    end: { date: last.add({ days: 1 }).toString() },
  });
}

/** As on iPad, a bar dropped into the hours gets one hour. */
function movedEventEnd(data: EventMove, start: Temporal.ZonedDateTime) {
  return start.add({
    minutes: data.event.start.date
      ? 60
      : durationInMinutes(data.start, data.end, 0),
  });
}

function movedRange(data: ItemMove, start: Temporal.ZonedDateTime): TimeRange {
  return {
    end:
      data.type === "task"
        ? start.add({ minutes: data.task.durationMinutes })
        : movedEventEnd(data, start),
    start,
  };
}

/** The times a drag gives, or null for an edge on another day (resizedRange). */
export function draggedRange(data: DragData, target: Temporal.ZonedDateTime) {
  if ("direction" in data) {
    return resizedRange({ ...data, target });
  }
  return movedRange(
    data,
    target.subtract({ minutes: data.grabOffsetMinutes ?? 0 })
  );
}

/** Where a drag of `days` across the month goes: its time and length stay. */
export function movedByDays(
  data: ItemMove,
  days: number,
  { date, timeZone }: MonthDayDropData
): Landing {
  if (data.type === "google-event" && data.event.start.date) {
    return { type: "all-day", ...allDayDates(data, days) };
  }
  if (data.type === "task") {
    const { startDate, startTime } = data.task;
    if (!startTime) {
      return { type: "all-day", first: date, last: date };
    }
    // A row of the list wasn't grabbed on a day.
    const day = data.isRow || !startDate ? date : startDate.add({ days });
    const start = day.toZonedDateTime({ plainTime: startTime, timeZone });
    return { type: "month", ...movedRange(data, start) };
  }
  return { type: "month", ...movedRange(data, data.start.add({ days })) };
}

/** A drop back where the event already was changes nothing, so it returns null. */
export function buildGoogleTimedUpdate(
  data: ActiveGoogleEventData,
  { end, start }: TimeRange
): UpdateGoogleEventInput | null {
  if (
    !data.event.start.date &&
    start.equals(data.start) &&
    end.equals(data.end)
  ) {
    return null;
  }
  const timeZone = data.event.start.timeZone ?? start.timeZoneId;
  const at = (time: Temporal.ZonedDateTime) => ({
    dateTime: toGoogleDateTime(time.withTimeZone(timeZone)),
    timeZone,
  });
  return googleUpdate(data, { start: at(start), end: at(end) });
}
