import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import {
  getPrimaryRecurrenceRule,
  parseGoogleEventRecurrenceRule,
  recurrenceEndDay,
} from "./google-event-recurrence";

/** An all-day event moved into the hours has no prior duration to restore. */
export const EVENT_FROM_ROW_MINUTES = 60;

/** A Google event's start or end, as it sends them. */
export type EventTime = GoogleEvent["start"];

/**
 * A Google event's start or end with the edited time, keeping the source's
 * other fields (its time zone) but not the date form it no longer has: an
 * occurrence made all day sends a date, not its old dateTime as well
 * (which would keep the series timed), and the reverse.
 */
export function withEditedTime(
  source: EventTime | undefined,
  edited: EventTime
): EventTime {
  const { date: _date, dateTime: _dateTime, ...rest } = source ?? {};
  return { ...rest, ...edited };
}

/** The day an event starts on in `timeZone`. */
export function eventStartDay(start: EventTime | undefined, timeZone: string) {
  if (start?.date) {
    return Temporal.PlainDate.from(start.date);
  }
  return start?.dateTime
    ? Temporal.Instant.from(start.dateTime)
        .toZonedDateTimeISO(timeZone)
        .toPlainDate()
    : null;
}

/**
 * Null when an event can be saved with what a save sends, or why not, the
 * same words on web and iOS. An edit sends its repeat only when that changed,
 * so an occurrence can still move past the end of its series.
 */
export function eventSaveBlockedReason(
  { end, recurrence, start }: Pick<GoogleEvent, "end" | "recurrence" | "start">,
  /** The zone the repeat's end day is picked in. */
  timeZone: string
): string | null {
  // Not by the clock, which can say the opposite over a DST change. Google's
  // all-day end date is the day after the last one.
  const isReversed =
    start.date && end.date
      ? Temporal.PlainDate.compare(end.date, start.date) <= 0
      : start.dateTime &&
        end.dateTime &&
        Temporal.Instant.compare(end.dateTime, start.dateTime) < 0;
  if (isReversed) {
    return "Ends before it starts.";
  }
  const rule = getPrimaryRecurrenceRule(recurrence);
  const { end: repeatEnd } = parseGoogleEventRecurrenceRule(rule);
  const lastDay =
    repeatEnd.type === "until" && recurrenceEndDay(repeatEnd.date, timeZone);
  const firstDay = eventStartDay(start, timeZone);
  return lastDay &&
    firstDay &&
    Temporal.PlainDate.compare(lastDay, firstDay) < 0
    ? "Choose a repeat end date on or after the start date."
    : null;
}
