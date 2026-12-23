import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";

/**
 * Where a new event goes: a calendar the user can write to, the primary one if
 * it's shown, else the first shown.
 */
export function useNewEventCalendar() {
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const hasGoogleAccount = useAtomValue(googleAccountsDataAtom).length > 0;
  const isLoading = useAtomValue(googleCalendarsLoadingAtom);
  const writable = useAtomValue(resolvedVisibleCalendarIdsAtom).flatMap(
    ({ accountId, calendarId }) =>
      calendars.filter(
        (each) =>
          each.accountId === accountId &&
          each.calendar.id === calendarId &&
          canWriteCalendar(each.calendar.accessRole)
      )
  );
  const calendar =
    calendars.find(
      (each) => each.calendar.primary && writable.includes(each)
    ) ??
    writable.at(0) ??
    null;
  return {
    /** Why there is none. */
    blockedReason: calendar
      ? null
      : eventCreationBlockedReason({ hasGoogleAccount, loading: isLoading }),
    calendar,
    isLoading,
  };
}
