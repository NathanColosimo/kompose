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

export const {
  valueAtom: visibleCalendarsAtom,
  settledAtom: visibleCalendarsHydratedAtom,
} = createPersistedAtom<VisibleCalendars>("visible-calendars", null, "once");

export function isCalendarVisible(
  visibleCalendars: CalendarIdentifier[],
  accountId: string,
  calendarId: string
): boolean {
  return visibleCalendars.some(
    (c) => c.accountId === accountId && c.calendarId === calendarId
  );
}

export function toggleCalendarSelection(
  prev: CalendarIdentifier[],
  target: CalendarIdentifier
): CalendarIdentifier[] {
  const exists = prev.some(
    (c) =>
      c.accountId === target.accountId && c.calendarId === target.calendarId
  );

  return exists
    ? prev.filter(
        (c) =>
          !(
            c.accountId === target.accountId &&
            c.calendarId === target.calendarId
          )
      )
    : [...prev, target];
}
