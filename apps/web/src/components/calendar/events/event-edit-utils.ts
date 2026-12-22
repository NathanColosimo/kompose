import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  formatAllDayWhen,
  formatEventWhen,
  moveEventStart,
} from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";
import {
  dateToDateString,
  isoStringToZonedDateTime,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";

export interface TemporalFormValues {
  allDay: boolean;
  endDate: Date | null;
  /** Zoned moments retain which half of a repeated hour the form means. */
  endMoment?: string;
  endTime: string;
  startDate: Date | null;
  startMoment?: string;
  startTime: string;
}

export interface EventFormValues extends TemporalFormValues {
  colorId?: string;
  description: string;
  location: string;
  recurrence: string[];
  selectedAccountId: string;
  selectedCalendarId: string;
  summary: string;
}

export function sameValue(
  a: EventFormValues[keyof EventFormValues],
  b: typeof a
) {
  // A slot's date holds its time ("1:45 AM"), a picked one midnight.
  if (a instanceof Date && b instanceof Date) {
    return pickerDateToTemporal(a).equals(pickerDateToTemporal(b));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.join("\n") === b.join("\n");
  }
  return a === b;
}

const TIME_FIELDS: (keyof EventFormValues)[] = [
  "allDay",
  "endDate",
  "endMoment",
  "endTime",
  "startDate",
  "startMoment",
  "startTime",
];

/**
 * What the form takes from its event when that changes, from the form with
 * no edits `before` to the one `now`: all but what was edited. The time is
 * one field, as a new start could come after an edited end.
 */
export function fieldsToFollow(
  form: EventFormValues,
  before: EventFormValues,
  now: EventFormValues,
  /** The user gave the event its new time, after any they typed. */
  isOwnTime: boolean
): (keyof EventFormValues)[] {
  const fields: (keyof EventFormValues)[][] = [
    TIME_FIELDS,
    ["colorId"],
    ["description"],
    ["location"],
    ["recurrence"],
    ["summary"],
  ];
  return fields
    .filter((names) => {
      const isSame = (a: EventFormValues, b: EventFormValues) =>
        names.every((name) => sameValue(a[name], b[name]));
      const isEdited = !(
        isSame(form, before) ||
        (isOwnTime && names === TIME_FIELDS)
      );
      return !(isEdited || isSame(before, now));
    })
    .flat();
}

/** The form's range as Temporal values, for moves and validation. */
export function eventFormRange(values: TemporalFormValues, startDate: Date) {
  const time = (value: string) =>
    !values.allDay && value ? Temporal.PlainTime.from(value) : null;
  const start = pickerDateToTemporal(startDate);
  return {
    end: values.endMoment
      ? Temporal.ZonedDateTime.from(values.endMoment)
      : undefined,
    endDate: values.endDate ? pickerDateToTemporal(values.endDate) : start,
    endTime: time(values.endTime),
    start: values.startMoment
      ? Temporal.ZonedDateTime.from(values.startMoment)
      : undefined,
    startDate: start,
    startTime: time(values.startTime),
  };
}

/** Move the form's start while retaining the shared helper's duration. */
export function moveEventFormStart(
  values: TemporalFormValues,
  next: { date?: Temporal.PlainDate; time?: Temporal.PlainTime },
  timeZone: string
): TemporalFormValues {
  if (!values.startDate) {
    return values;
  }
  const moved = moveEventStart(
    eventFormRange(values, values.startDate),
    next,
    timeZone
  );
  return {
    ...values,
    startMoment: moved.start?.toString(),
    endMoment: moved.end?.toString(),
    startDate: temporalToPickerDate(moved.startDate),
    endDate: temporalToPickerDate(moved.endDate),
    startTime:
      moved.startTime?.toString({ smallestUnit: "minute" }) ?? values.startTime,
    endTime:
      moved.endTime?.toString({ smallestUnit: "minute" }) ?? values.endTime,
  };
}

interface TemporalPayload {
  endPayload: { date?: string; dateTime?: string; timeZone?: string };
  startPayload: { date?: string; dateTime?: string; timeZone?: string };
}

function buildDateTimeValue(
  date: Date | null,
  time: string,
  moment?: string
): Date | null {
  if (!(date && time)) {
    return null;
  }
  if (moment) {
    const zoned = Temporal.ZonedDateTime.from(moment);
    const clock = pickerDateToTemporal(date).toPlainDateTime(
      Temporal.PlainTime.from(time)
    );
    const resolved = zoned.toPlainDateTime().equals(clock)
      ? zoned
      : clock.toZonedDateTime(zoned.timeZoneId);
    return new Date(resolved.epochMilliseconds);
  }
  const [hours, minutes] = time.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return null;
  }
  const result = new Date(date);
  result.setHours(hours, minutes, 0, 0);
  return result;
}

export function buildTemporalPayload(
  values: TemporalFormValues,
  clamp: (
    start: Date | null,
    end: Date | null
  ) => {
    start: Date | null;
    end: Date | null;
  },
  options?: {
    timeZone?: string;
  }
): TemporalPayload | null {
  const isAllDayEvent = values.allDay;
  const startDate = values.startDate;
  const endDate = values.endDate ?? values.startDate;
  if (!startDate) {
    return null;
  }

  const resolvedTimes = clamp(startDate, endDate);

  const startDateTime = buildDateTimeValue(
    resolvedTimes.start,
    values.startTime,
    values.startMoment
  );
  const endDateTime = buildDateTimeValue(
    resolvedTimes.end,
    values.endTime,
    values.endMoment
  );

  const startPayload = isAllDayEvent
    ? { date: dateToDateString(startDate) }
    : {
        dateTime: startDateTime?.toISOString(),
        ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
      };

  const endPayload = isAllDayEvent
    ? {
        date: resolvedTimes.end
          ? pickerDateToTemporal(resolvedTimes.end).add({ days: 1 }).toString()
          : undefined,
      }
    : {
        dateTime: endDateTime?.toISOString(),
        ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
      };

  return {
    endPayload,
    startPayload,
  };
}

/** The same time or date range in the editor and the drop's scope question. */
export function eventWhen({ start, end }: GoogleEvent, timeZone: string) {
  if (start?.date) {
    const first = Temporal.PlainDate.from(start.date);
    // Google's all-day end date is exclusive.
    const last = end?.date
      ? Temporal.PlainDate.from(end.date).subtract({ days: 1 })
      : first;
    return formatAllDayWhen(first, last);
  }
  if (start?.dateTime && end?.dateTime) {
    return formatEventWhen(
      isoStringToZonedDateTime(start.dateTime, timeZone),
      isoStringToZonedDateTime(end.dateTime, timeZone)
    );
  }
}

export function eventScopeSubject(
  event: GoogleEvent,
  moved: boolean,
  timeZone: string
) {
  const when = eventWhen(event, timeZone);
  return when
    ? { moved, name: event.summary || "(No title)", when }
    : undefined;
}

export function eventStartDay(
  start: GoogleEvent["start"] | undefined,
  timeZone: string
) {
  if (start?.date) {
    return Temporal.PlainDate.from(start.date);
  }
  return start?.dateTime
    ? isoStringToZonedDateTime(start.dateTime, timeZone).toPlainDate()
    : null;
}

/** A day move would be lost when Entire series keeps the first event's date. */
export function saveFacts({
  edited,
  event,
  timeZone,
}: {
  edited: Pick<GoogleEvent, "start">;
  event: GoogleEvent;
  timeZone: string;
}): Pick<EventSaveChanges, "dateMoved"> {
  return {
    dateMoved:
      eventStartDay(edited.start, timeZone)?.toString() !==
      eventStartDay(event.start, timeZone)?.toString(),
  };
}
