import { eventTitle } from "@kompose/google-cal/event-title";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { repeatChanged } from "@kompose/state/google-event-recurrence";
import {
  eventSaveBlockedReason,
  eventStartDay,
} from "@kompose/state/google-event-times";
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

/**
 * The day of an end set to `endTime`. An event under 12 hours long stays that
 * short where it can: from 11 PM, 1 AM is on the next day.
 */
export function endDateFor(
  values: TemporalFormValues,
  endTime: string
): Date | null {
  const { endDate, startDate, startTime } = values;
  if (!(startDate && startTime && endDate && values.endTime)) {
    return endDate;
  }
  const startDay = pickerDateToTemporal(startDate);
  const next = startDay.add({ days: endTime > startTime ? 0 : 1 });
  const isShort = (day: Temporal.PlainDate, time: string) =>
    day
      .toPlainDateTime(time)
      .since(startDay.toPlainDateTime(startTime))
      .total("hours") < 12;
  return isShort(pickerDateToTemporal(endDate), values.endTime) &&
    isShort(next, endTime)
    ? temporalToPickerDate(next)
    : endDate;
}

function buildDateTimeValue(
  date: Date,
  time: string,
  moment?: string
): Date | null {
  if (!time) {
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

/** The form's start and end as Google takes them, or null with no start day. */
export function buildTemporalPayload(
  values: TemporalFormValues,
  timeZone?: string
): Pick<GoogleEvent, "end" | "start"> | null {
  const { startDate } = values;
  if (!startDate) {
    return null;
  }
  const endDate = values.endDate ?? startDate;
  if (values.allDay) {
    return {
      end: {
        date: pickerDateToTemporal(endDate).add({ days: 1 }).toString(),
      },
      start: { date: dateToDateString(startDate) },
    };
  }
  const at = (date: Date, time: string, moment?: string) => ({
    dateTime: buildDateTimeValue(date, time, moment)?.toISOString(),
    ...(timeZone ? { timeZone } : {}),
  });
  return {
    end: at(endDate, values.endTime, values.endMoment),
    start: at(startDate, values.startTime, values.startMoment),
  };
}

/** Why the form can't be saved as it is, or null. */
export function formBlockedReason(
  values: EventFormValues,
  /** The event's or its series' repeat; none for a new event. */
  savedRecurrence: string[],
  /** The zone the repeat's end day is picked in. */
  timeZone: string
): string | null {
  const times = buildTemporalPayload(values);
  // A save leaves out a repeat that's still the series' own.
  const recurrence = repeatChanged({
    edited: true,
    recurrence: values.recurrence,
    source: savedRecurrence,
  })
    ? values.recurrence
    : undefined;
  return times && eventSaveBlockedReason({ ...times, recurrence }, timeZone);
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
  return when ? { moved, name: eventTitle(event), when } : undefined;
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
