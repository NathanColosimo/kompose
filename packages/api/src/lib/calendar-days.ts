import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";

/** The part of a timed item on one day, for layout. */
export interface DaySegment {
  segmentEnd: Temporal.ZonedDateTime;
  segmentStart: Temporal.ZonedDateTime;
}

/**
 * The part of [start, end) on `day`, or null when it doesn't touch that day,
 * so an overnight item shows on both days. A zero-length item (Google allows
 * one) is a point on its start's day, midnight included.
 */
export function daySegment(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  day: Temporal.PlainDate,
  timeZone: string
): DaySegment | null {
  const { compare } = Temporal.ZonedDateTime;
  const dayStart = day.toZonedDateTime({ timeZone });
  // The next day's own start: where a zone skips midnight, a day added to
  // this one's 01:00 start would end an hour late.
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

/** When a Google event is: whole days (the end is exclusive), or moments. */
type GoogleEventSpan =
  | { allDay: true; end: Temporal.PlainDate; start: Temporal.PlainDate }
  | {
      allDay: false;
      end: Temporal.ZonedDateTime;
      start: Temporal.ZonedDateTime;
    };

/**
 * Where the calendar puts a Google event: in the all-day row when it has
 * dates and no times, on the grid when both ends are times. Null for an
 * event it can't place (one end a date and the other a time, or unparseable).
 */
export function googleEventSpan(
  { end, start }: Pick<GoogleEvent, "end" | "start">,
  timeZone: string
): GoogleEventSpan | null {
  try {
    if (start.date && !start.dateTime && !end.dateTime) {
      const startDate = Temporal.PlainDate.from(start.date);
      return {
        allDay: true,
        end: end.date
          ? Temporal.PlainDate.from(end.date)
          : startDate.add({ days: 1 }),
        start: startDate,
      };
    }
    if (!(start.dateTime && end.dateTime)) {
      return null;
    }
    return {
      allDay: false,
      end: Temporal.Instant.from(end.dateTime).toZonedDateTimeISO(timeZone),
      start: Temporal.Instant.from(start.dateTime).toZonedDateTimeISO(timeZone),
    };
  } catch {
    return null;
  }
}
