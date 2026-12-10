import type { EventTimes } from "@kompose/state/event-reading";
import { readEventTitle, readOnDay } from "@kompose/state/event-reading";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { Temporal } from "temporal-polyfill";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import type { TemporalFormValues } from "./event-edit-utils";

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
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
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

/** An end the user set before the title moved the start can't come first. */
function withEndAfterStart(values: WhenValues): WhenValues {
  if (!(values.startDate && values.endDate)) {
    return values;
  }
  const start = pickerDateToTemporal(values.startDate);
  const endDate =
    Temporal.PlainDate.compare(pickerDateToTemporal(values.endDate), start) < 0
      ? values.startDate
      : values.endDate;
  const endsEarlyThatDay =
    !values.allDay &&
    values.endTime !== "" &&
    pickerDateToTemporal(endDate).equals(start) &&
    // "HH:mm" sorts as text.
    values.endTime < values.startTime;
  if (endDate === values.endDate && !endsEarlyThatDay) {
    return values;
  }
  return {
    ...values,
    endDate,
    endMoment: undefined,
    endTime: endsEarlyThatDay ? values.startTime : values.endTime,
  };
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
  read,
  text,
  timeZone,
}: {
  base: WhenValues;
  edits: WhenEdits;
  read: ParsedTask | null;
  text?: string;
  timeZone: string;
}): { title: string | null; values: WhenValues } {
  const times = timesOf(base);
  const { draft, title } = times
    ? readEventTitle(
        times,
        read && readOnDay(read, times.startDate, timeZone, text),
        timeZone,
        text
      )
    : { draft: null, title: null };
  if (!(draft && title)) {
    return { title: null, values: { ...base, ...edits } };
  }
  return {
    title,
    values: withEndAfterStart({ ...valuesOf(draft, base), ...edits }),
  };
}
