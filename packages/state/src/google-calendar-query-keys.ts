import { googleEventSpan } from "@kompose/google-cal/event-span";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { QueryClient } from "@tanstack/query-core";
import { Temporal } from "temporal-polyfill";
import type { CalendarIdentifier } from "./atoms/visible-calendars";
import { refreshQueries } from "./refresh-queries";

export interface GoogleEventsWindow {
  timeMax: string;
  timeMin: string;
}

export const GOOGLE_CALENDARS_QUERY_KEY = ["google-calendars"] as const;
const GOOGLE_COLORS_QUERY_KEY = ["google-colors"] as const;
export const GOOGLE_EVENTS_QUERY_KEY = ["google-events"] as const;
/** A recurring event's series (its master), as loaded for its editor. */
export const GOOGLE_EVENT_MASTER_QUERY_KEY = ["google-event-master"] as const;

/** The series loaded for one calendar's events. */
export function getGoogleEventMastersByCalendarQueryKey(
  calendar: CalendarIdentifier
) {
  return [
    ...GOOGLE_EVENT_MASTER_QUERY_KEY,
    calendar.accountId,
    calendar.calendarId,
  ] as const;
}

/**
 * After a write to a calendar's events: its listed events, and the series
 * loaded for them, are stale. A series kept fresh past its own edit would
 * hand its old rule to the next save (a new repeat undone by a move).
 */
export async function invalidateGoogleEventQueries(
  queryClient: QueryClient,
  calendars: CalendarIdentifier[]
): Promise<void> {
  await Promise.all(
    calendars.flatMap((calendar) => [
      refreshQueries(queryClient, getGoogleEventsByCalendarQueryKey(calendar)),
      refreshQueries(
        queryClient,
        getGoogleEventMastersByCalendarQueryKey(calendar)
      ),
    ])
  );
}

export function getGoogleCalendarsQueryKey(accountId: string) {
  return [...GOOGLE_CALENDARS_QUERY_KEY, accountId] as const;
}

/** Unfiltered months only. Search results share the calendar prefix. */
export function getGoogleEventWindowsQueryKey(calendar: CalendarIdentifier) {
  return [...getGoogleEventsByCalendarQueryKey(calendar), "window"] as const;
}

export function getGoogleEventsQueryKey(
  calendar: CalendarIdentifier,
  window: GoogleEventsWindow
) {
  return [
    ...getGoogleEventWindowsQueryKey(calendar),
    window.timeMin,
    window.timeMax,
  ] as const;
}

/** Whether the key is of a month that has the event. A search's isn't. */
export function isMonthWithEvent(
  [, , , kind, timeMin, timeMax]: readonly unknown[],
  event: GoogleEvent
): boolean {
  const timeZone = Temporal.Now.timeZoneId();
  const span = kind === "window" ? googleEventSpan(event, timeZone) : null;
  const at = (time: Temporal.PlainDate | Temporal.ZonedDateTime) =>
    (time instanceof Temporal.PlainDate ? time.toZonedDateTime(timeZone) : time)
      .epochMilliseconds;
  return (
    span !== null &&
    at(span.start) < Date.parse(String(timeMax)) &&
    at(span.end) > Date.parse(String(timeMin))
  );
}

export function getGoogleEventsByCalendarQueryKey(
  calendar: CalendarIdentifier
) {
  return [
    ...GOOGLE_EVENTS_QUERY_KEY,
    calendar.accountId,
    calendar.calendarId,
  ] as const;
}

export function getGoogleColorsQueryKey(accountId: string) {
  return [...GOOGLE_COLORS_QUERY_KEY, accountId] as const;
}
