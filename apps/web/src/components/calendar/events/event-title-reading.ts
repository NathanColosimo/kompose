import type { EventTimes } from "@kompose/state/event-reading";
import { readEventTitle, readOnDay } from "@kompose/state/event-reading";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { Temporal } from "temporal-polyfill";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import type { TemporalFormValues } from "./event-edit-utils";
import {
  endDateFor,
  eventFormRange,
  moveEventFormStart,
} from "./event-edit-utils";

/** The only fields a title reading can write to the form. */
export type WhenValues = TemporalFormValues & { recurrence: string[] };

function sameValue(a: unknown, b: unknown) {
  // A slot's date holds its time ("1:45 AM"), a picked one midnight.
  if (a instanceof Date && b instanceof Date) {
    return pickerDateToTemporal(a).equals(pickerDateToTemporal(b));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.join("\n") === b.join("\n");
  }
  return a === b;
}

/**
 * The fields that differ in `after`, with its values. An all-day event's
 * times aren't shown or saved, so they don't count.
 */
export function changedFields<T extends TemporalFormValues>(
  before: T,
  after: T
): Partial<T> {
  const changed: Partial<T> = {};
  for (const field in after) {
    if (
      !(
        sameValue(before[field], after[field]) ||
        (before.allDay && after.allDay && TIME_OR_MOMENT.test(field))
      )
    ) {
      changed[field] = after[field];
    }
  }
  return changed;
}

const TIME_OR_MOMENT = /(?:Time|Moment)$/u;

const TIME_FIELDS = [
  "endDate",
  "endTime",
  "startDate",
  "startTime",
] as const satisfies readonly (keyof WhenValues)[];

/**
 * The hand-set times after the task tab hands `values` back to a form that
 * showed `shown`: the ones set here that came back as they were, and the
 * ones changed there. The rest (all day, the repeat, which the task tab
 * doesn't keep) the title reads again.
 */
export function editsAfterTaskTab(
  edits: Partial<WhenValues>,
  shown: WhenValues,
  values: WhenValues
): Partial<WhenValues> {
  const changed = changedFields(shown, values);
  return Object.fromEntries(
    TIME_FIELDS.filter(
      (field) =>
        field in changed ||
        (field in edits && sameValue(edits[field], values[field]))
    ).map((field) => [field, values[field]])
  );
}

const pickerTime = (value: Temporal.PlainTime | null, kept: string) =>
  value ? value.toString({ smallestUnit: "minute" }) : kept;

/**
 * A day read as all day keeps the slot's times in the form, for turning
 * all day off again. A time the reading moved loses the slot's moment.
 */
function valuesOf(times: EventTimes, base: WhenValues): WhenValues {
  const values: WhenValues = {
    allDay: times.allDay,
    endDate: temporalToPickerDate(times.endDate),
    endTime: pickerTime(times.endTime, base.endTime),
    recurrence: times.recurrence,
    startDate: temporalToPickerDate(times.startDate),
    startTime: pickerTime(times.startTime, base.startTime),
  };
  const moved = changedFields(base, values);
  return {
    ...values,
    endMoment:
      moved.endDate || moved.endTime !== undefined ? undefined : base.endMoment,
    startMoment:
      moved.startDate || moved.startTime !== undefined
        ? undefined
        : base.startMoment,
  };
}

/**
 * What an event's form shows: `base` (the event, or the slot for a new one)
 * with what a new event's title reads, then the user's own `edits`. `title` is
 * the title without the words read, or null when nothing was.
 */
export function readEventForm<T extends WhenValues>({
  base,
  edits,
  now,
  read,
}: {
  base: T;
  edits: Partial<T>;
  /** In the app's time zone. */
  now: Temporal.ZonedDateTime;
  read: ParsedTask | null;
}): { title: string | null; values: T } {
  const times = {
    ...eventFormRange(base),
    allDay: base.allDay,
    recurrence: base.recurrence,
  };
  const { draft, title } = readEventTitle(
    times,
    read && readOnDay(read, times, now),
    now.timeZoneId
  );
  const fromTitle = { ...base, ...(title && valuesOf(draft, base)) };
  const allDay = edits.allDay ?? fromTitle.allDay;
  const range = {
    ...fromTitle,
    ...((edits.startDate || edits.startTime) &&
      moveEventFormStart(
        { ...fromTitle, allDay },
        {
          date: edits.startDate && pickerDateToTemporal(edits.startDate),
          time:
            !allDay && edits.startTime
              ? Temporal.PlainTime.from(edits.startTime)
              : undefined,
        },
        now.timeZoneId
      )),
  };
  const values = { ...range, ...edits };
  // An end picked on another day than the one it had is stored with its day.
  if (edits.endTime && !(edits.endDate || allDay)) {
    const { endTime } = range;
    values.endDate = endDateFor({ ...values, endTime }, edits.endTime);
  }
  // An end the user set by hand keeps its time when the title moves the start
  // to another day, and goes to that day. An end before the start that day is
  // the user's to fix: the form says so.
  if (
    changedFields<WhenValues>(base, fromTitle).startDate &&
    values.endDate < values.startDate
  ) {
    return {
      title,
      values: { ...values, endDate: values.startDate, endMoment: undefined },
    };
  }
  return { title, values };
}
