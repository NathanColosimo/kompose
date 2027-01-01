import { createPersistedAtom } from "../storage";

export interface CalendarIdentifier {
  accountId: string;
  calendarId: string;
}

/**
 * Persisted calendar visibility selection.
 *
 * - `null`: no explicit saved preference yet
 * - `[]`: explicitly hide all calendars
 * - `[...ids]`: only those calendars visible
 */
export type VisibleCalendars = CalendarIdentifier[] | null;

const isIdentifier = (value: unknown): value is CalendarIdentifier =>
  typeof value === "object" &&
  value !== null &&
  "accountId" in value &&
  typeof value.accountId === "string" &&
  "calendarId" in value &&
  typeof value.calendarId === "string";

export const {
  valueAtom: visibleCalendarsAtom,
  settledAtom: visibleCalendarsHydratedAtom,
} = createPersistedAtom(
  "visible-calendars",
  null,
  "once",
  (value): value is VisibleCalendars =>
    value === null || (Array.isArray(value) && value.every(isIdentifier))
);

function matchesCalendar({ accountId, calendarId }: CalendarIdentifier) {
  return (calendar: CalendarIdentifier) =>
    calendar.accountId === accountId && calendar.calendarId === calendarId;
}

export function isCalendarVisible(
  visibleCalendars: CalendarIdentifier[],
  accountId: string,
  calendarId: string
): boolean {
  return visibleCalendars.some(matchesCalendar({ accountId, calendarId }));
}

export function toggleCalendarSelection(
  prev: CalendarIdentifier[],
  target: CalendarIdentifier
): CalendarIdentifier[] {
  const matches = matchesCalendar(target);
  return prev.some(matches)
    ? prev.filter((calendar) => !matches(calendar))
    : [...prev, target];
}
