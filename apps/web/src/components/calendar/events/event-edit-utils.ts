import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import { seriesEditFields } from "@kompose/state/series-edit";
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

/** How many days after its first day an event ends. */
export function endDays({ endDate, startDate }: TemporalFormValues) {
  return startDate && endDate
    ? pickerDateToTemporal(startDate).until(pickerDateToTemporal(endDate)).days
    : 0;
}

/**
 * The day of an end set to `time`, or null when it stays: it's on a later day
 * already, or on the next one and `keepsNextDay`. From 11 PM, "1am" is the
 * next morning and "11:30pm" the same evening. From 8:30, "8am" is neither:
 * its start moves next.
 */
export function endDayAt(
  time: string,
  { endDate, endTime, startDate, startTime }: TemporalFormValues,
  keepsNextDay: boolean
) {
  if (!(endDate && startDate && startTime)) {
    return null;
  }
  const isNextMorning = (clock: string) =>
    Temporal.PlainTime.from(startTime).until(clock).total("hours") <= -12;
  const start = pickerDateToTemporal(startDate);
  const { days } = start.until(pickerDateToTemporal(endDate));
  return days === 0 ||
    (days === 1 && !keepsNextDay && endTime && isNextMorning(endTime))
    ? temporalToPickerDate(start.add({ days: isNextMorning(time) ? 1 : 0 }))
    : null;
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

/** An occurrence gets the full edit; a series gets only the changed details. */
export function eventForScope({
  edited,
  occurrence,
  scope,
}: {
  edited: GoogleEvent;
  occurrence: GoogleEvent | undefined;
  scope: RecurrenceScope;
}): GoogleEvent {
  if (scope === "this" || !occurrence?.recurringEventId) {
    return edited;
  }
  return {
    ...seriesEditFields({
      edited: { ...edited, summary: edited.summary ?? "" },
      occurrence,
    }),
    id: edited.id,
    ...(edited.recurrence === undefined
      ? {}
      : { recurrence: edited.recurrence }),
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
