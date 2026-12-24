import type { GuestEdit } from "@kompose/google-cal/event-guests";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { repeatChanged } from "@kompose/state/google-event-recurrence";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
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
  guests: GuestEdit;
  location: string;
  recurrence: string[];
  selectedAccountId: string;
  selectedCalendarId: string;
  summary: string;
}

/**
 * Whether the form shows something else than it opened with. The days are
 * compared without a time: a slot's date holds its own, a picked one
 * midnight. The exact moments are gone once a time is edited, even one put
 * back.
 */
export function eventFormChanged(
  opened: EventFormValues,
  values: EventFormValues
): boolean {
  const shown = (form: EventFormValues) =>
    JSON.stringify({
      ...form,
      endDate: form.endDate?.toDateString(),
      endMoment: null,
      recurrence: null,
      startDate: form.startDate?.toDateString(),
      startMoment: null,
    });
  return (
    shown(values) !== shown(opened) ||
    repeatChanged({
      edited: true,
      recurrence: values.recurrence,
      source: opened.recurrence,
    })
  );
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

/**
 * Whether a save of an event with guests asks about emailing them. A color is
 * the user's own; guests see everything else. "This and following" makes a new
 * series, which guests get as a new invitation, also for a color.
 */
export function asksToEmailGuests(
  save: {
    calendarChanged?: object;
    patternChanged: boolean;
    variables: Pick<UpdateGoogleEventInput, "event" | "guests">;
  } | null,
  event: GoogleEvent | undefined,
  scope: RecurrenceScope
) {
  const guests = save?.variables.guests;
  if (!(save && event && guests)) {
    return false;
  }
  const { event: edited } = save.variables;
  const {
    colorId: _color,
    end,
    start,
    ...details
  } = seriesEditFields({
    edited: { ...edited, summary: edited.summary ?? "" },
    occurrence: event,
  });
  const at = ({ date, dateTime }: GoogleEvent["start"]) =>
    date ?? Date.parse(dateTime ?? "");
  return (
    scope === "following" ||
    save.calendarChanged !== undefined ||
    save.patternChanged ||
    guests.add.length > 0 ||
    guests.remove.length > 0 ||
    at(start) !== at(event.start) ||
    at(end) !== at(event.end) ||
    Object.values(details).some((detail) => detail !== undefined)
  );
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
