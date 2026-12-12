import type { EventTimes } from "@kompose/state/event-reading";
import { readEventTitle, readOnDay } from "@kompose/state/event-reading";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { Temporal } from "temporal-polyfill";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import type { TemporalFormValues } from "./event-edit-utils";
import { moveEventFormStart } from "./event-edit-utils";

/** The fields a new event's typed title can set: when it happens. */
export interface WhenValues extends TemporalFormValues {
  recurrence: string[];
}

/** The ones the user set by hand, which the title's reading leaves alone. */
export type WhenEdits = Partial<WhenValues>;

const WHEN_FIELDS = [
  "allDay",
  "endDate",
  "endMoment",
  "endTime",
  "recurrence",
  "startDate",
  "startMoment",
  "startTime",
] as const satisfies readonly (keyof WhenValues)[];

export function whenOf(values: WhenValues): WhenValues {
  return Object.fromEntries(
    WHEN_FIELDS.map((field) => [field, values[field]])
  ) as unknown as WhenValues;
}

function sameValue(a: WhenValues[keyof WhenValues], b: typeof a) {
  // A slot's date holds its time ("1:45 AM"), a picked one midnight.
  if (a instanceof Date && b instanceof Date) {
    return pickerDateToTemporal(a).equals(pickerDateToTemporal(b));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.join("\n") === b.join("\n");
  }
  return a === b;
}

/** The fields that differ in `after`, with its values. */
export function whenChanged(before: WhenValues, after: WhenValues): WhenEdits {
  return Object.fromEntries(
    WHEN_FIELDS.filter((field) => !sameValue(before[field], after[field])).map(
      (field) => [field, after[field]]
    )
  );
}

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
  edits: WhenEdits,
  shown: WhenValues,
  values: WhenValues
): WhenEdits {
  const changed = whenChanged(shown, values);
  return Object.fromEntries(
    TIME_FIELDS.filter(
      (field) =>
        field in changed ||
        (field in edits && sameValue(edits[field], values[field]))
    ).map((field) => [field, values[field]])
  );
}

function timesOf(values: WhenValues): EventTimes | null {
  if (!values.startDate) {
    return null;
  }
  const time = (value: string) =>
    !values.allDay && value ? Temporal.PlainTime.from(value) : null;
  const startDate = pickerDateToTemporal(values.startDate);
  return {
    allDay: values.allDay,
    endDate: values.endDate ? pickerDateToTemporal(values.endDate) : startDate,
    endTime: time(values.endTime),
    recurrence: values.recurrence,
    startDate,
    startTime: time(values.startTime),
  };
}

/**
 * A day read as all day keeps the slot's times in the form, for turning
 * all day off again. A time the reading moved loses the slot's moment.
 */
function valuesOf(times: EventTimes, base: WhenValues): WhenValues {
  const time = (value: Temporal.PlainTime | null, kept: string) =>
    value ? value.toString({ smallestUnit: "minute" }) : kept;
  const values: WhenValues = {
    allDay: times.allDay,
    endDate: temporalToPickerDate(times.endDate),
    endTime: time(times.endTime, base.endTime),
    recurrence: times.recurrence,
    startDate: temporalToPickerDate(times.startDate),
    startTime: time(times.startTime, base.startTime),
  };
  const moved = whenChanged(base, values);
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
 * An end the user set by hand keeps its time when the title moves the start
 * to another day, and goes to that day. An end before the start that day is
 * the user's to fix: the form says so.
 */
function withEndAfterStart(values: WhenValues): WhenValues {
  if (!(values.startDate && values.endDate)) {
    return values;
  }
  const start = pickerDateToTemporal(values.startDate);
  if (
    Temporal.PlainDate.compare(pickerDateToTemporal(values.endDate), start) >= 0
  ) {
    return values;
  }
  return { ...values, endDate: values.startDate, endMoment: undefined };
}

/**
 * When a new event happens: `base` (the slot's times) with what its title
 * reads, then the user's own `edits`. `title` is the title without the
 * words read, or null when nothing was. `text` is the title as typed, when
 * `read` is of it.
 */
export function readWhen({
  base,
  edits,
  now,
  read,
  text,
}: {
  base: WhenValues;
  edits: WhenEdits;
  /** In the app's time zone. */
  now: Temporal.ZonedDateTime;
  read: ParsedTask | null;
  text?: string;
}): { title: string | null; values: WhenValues } {
  const times = timesOf(base);
  const { draft, title } = times
    ? readEventTitle(
        times,
        read &&
          readOnDay(
            read,
            { day: times.startDate, time: times.startTime },
            now,
            text
          ),
        now.timeZoneId,
        text
      )
    : { draft: null, title: null };
  const fromTitle = draft && title ? valuesOf(draft, base) : base;
  const moved =
    edits.startDate || edits.startTime
      ? moveEventFormStart(
          fromTitle,
          {
            date: edits.startDate
              ? pickerDateToTemporal(edits.startDate)
              : undefined,
            time:
              !fromTitle.allDay && edits.startTime
                ? Temporal.PlainTime.from(edits.startTime)
                : undefined,
          },
          now.timeZoneId
        )
      : null;
  const values = { ...fromTitle, ...moved, ...edits };
  return {
    title,
    values: whenChanged(base, fromTitle).startDate
      ? withEndAfterStart(values)
      : values,
  };
}
