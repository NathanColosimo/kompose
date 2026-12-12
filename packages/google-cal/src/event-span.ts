import { Temporal } from "temporal-polyfill";
import type { Event as GoogleEvent } from "./schema";

/**
 * Where the calendar puts a Google event: in the all-day row when it has
 * dates and no times, on the grid when both ends are times. An all-day end
 * date is exclusive: a trip from the 11th to the 13th is on the 11th and
 * 12th. Null for an event it can't place.
 */
export function googleEventSpan(
  { end, start }: Pick<GoogleEvent, "end" | "start">,
  timeZone: string
) {
  try {
    if (start.date && !start.dateTime && !end.dateTime) {
      const startDate = Temporal.PlainDate.from(start.date);
      return {
        allDay: true as const,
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
      allDay: false as const,
      end: Temporal.Instant.from(end.dateTime).toZonedDateTimeISO(timeZone),
      start: Temporal.Instant.from(start.dateTime).toZonedDateTimeISO(timeZone),
    };
  } catch {
    return null;
  }
}
