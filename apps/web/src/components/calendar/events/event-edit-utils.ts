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
  endDate: Date;
  /** Zoned moments retain which half of a repeated hour the form means. */
  endMoment?: string;
  endTime: string;
  startDate: Date;
  startMoment?: string;
  startTime: string;
}

export interface EventFormValues extends TemporalFormValues {
  colorId?: string;
  conferenceData?: GoogleEvent["conferenceData"];
  description: string;
  location: string;
  recurrence: string[];
  selectedAccountId: string;
  selectedCalendarId: string;
  summary: string;
}

/** The form's range as Temporal values, for moves and validation. */
export function eventFormRange(values: TemporalFormValues) {
  const time = (value: string) =>
    values.allDay ? null : Temporal.PlainTime.from(value);
  return {
    end: values.endMoment
      ? Temporal.ZonedDateTime.from(values.endMoment)
      : undefined,
    endDate: pickerDateToTemporal(values.endDate),
    endTime: time(values.endTime),
    start: values.startMoment
      ? Temporal.ZonedDateTime.from(values.startMoment)
      : undefined,
    startDate: pickerDateToTemporal(values.startDate),
    startTime: time(values.startTime),
  };
}

/**
 * Moves the form's start, keeping the event's length (shared with iOS): a
 * 2–4 PM meeting moved to 3 PM ends at 5 PM, onto the next day past midnight.
 */
export function moveEventFormStart(
  values: TemporalFormValues,
  next: { date?: Temporal.PlainDate; time?: Temporal.PlainTime },
  timeZone: string
): TemporalFormValues {
  const moved = moveEventStart(eventFormRange(values), next, timeZone);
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
export function endDateFor(values: TemporalFormValues, endTime: string) {
  const { endDate, startDate, startTime } = values;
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

/** The form's start and end as Google takes them. */
export function buildTemporalPayload(
  values: TemporalFormValues,
  timeZone?: string
): Pick<GoogleEvent, "end" | "start"> {
  if (values.allDay) {
    return {
      end: {
        date: pickerDateToTemporal(values.endDate).add({ days: 1 }).toString(),
      },
      start: { date: dateToDateString(values.startDate) },
    };
  }
  const at = (date: Date, time: string, moment?: string) => {
    const clock = pickerDateToTemporal(date).toPlainDateTime(time);
    const held = moment ? Temporal.ZonedDateTime.from(moment) : null;
    const { epochMilliseconds } = held?.toPlainDateTime().equals(clock)
      ? held
      : clock.toZonedDateTime(held?.timeZoneId ?? Temporal.Now.timeZoneId());
    return {
      dateTime: new Date(epochMilliseconds).toISOString(),
      ...(timeZone ? { timeZone } : {}),
    };
  };
  return {
    end: at(values.endDate, values.endTime, values.endMoment),
    start: at(values.startDate, values.startTime, values.startMoment),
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
  // A save leaves out a repeat that's still the series' own.
  const recurrence = repeatChanged({
    edited: true,
    recurrence: values.recurrence,
    source: savedRecurrence,
  })
    ? values.recurrence
    : undefined;
  return eventSaveBlockedReason(
    { ...buildTemporalPayload(values), recurrence },
    timeZone
  );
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
