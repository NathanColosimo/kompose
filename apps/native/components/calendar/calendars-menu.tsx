import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import {
  isCalendarVisible,
  toggleCalendarSelection,
  visibleCalendarsAtom,
} from "@kompose/state/atoms/visible-calendars";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom } from "jotai";

/**
 * With nothing saved every calendar shows, and the first one chosen saves
 * every calendar but that one. So a choice waits until every account's list
 * has loaded (`isLoading`): made before, it would hide the rest for good.
 */
export function useCalendarToggles() {
  const accounts = useAtomValue(googleAccountsDataAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const isLoading = useAtomValue(googleCalendarsLoadingAtom);
  const visible = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const setVisibleCalendars = useSetAtom(visibleCalendarsAtom);

  const everyCalendar = calendars.map((entry) => ({
    accountId: entry.accountId,
    calendarId: entry.calendar.id,
  }));
  const allShown = visible.length >= everyCalendar.length;
  return {
    accounts,
    allShown,
    calendarsOf: (accountId: string) =>
      calendars.filter((entry) => entry.accountId === accountId),
    hasCalendars: everyCalendar.length > 0,
    isLoading,
    isShown: (accountId: string, calendarId: string) =>
      isCalendarVisible(visible, accountId, calendarId),
    toggle: (accountId: string, calendarId: string) =>
      setVisibleCalendars((saved) =>
        toggleCalendarSelection(saved ?? everyCalendar, {
          accountId,
          calendarId,
        })
      ),
    // Nothing saved shows every calendar, also one added later.
    toggleAll: () => setVisibleCalendars(allShown ? [] : null),
  };
}

/**
 * A hook that returns the menu, not a component: `Stack.Toolbar.Menu` only
 * takes menus and actions as its direct children. The menu is made again
 * when a tick changes, which closes it, even for an item that asks to keep
 * it open.
 */
export function useCalendarsMenu() {
  const {
    accounts,
    allShown,
    calendarsOf,
    hasCalendars,
    isLoading,
    isShown,
    toggle,
    toggleAll,
  } = useCalendarToggles();

  return (
    <Stack.Toolbar.Menu icon="calendar.badge.checkmark" title="Calendars">
      {accounts.map(({ accountId, email, name }) => (
        <Stack.Toolbar.Menu
          inline
          key={accountId}
          title={email || name || "Google"}
        >
          {calendarsOf(accountId).map(({ calendar }) => (
            <Stack.Toolbar.MenuAction
              disabled={isLoading}
              isOn={isShown(accountId, calendar.id)}
              key={calendar.id}
              onPress={() => toggle(accountId, calendar.id)}
            >
              {calendar.summary ?? "Calendar"}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      ))}
      {hasCalendars ? (
        <Stack.Toolbar.MenuAction disabled={isLoading} onPress={toggleAll}>
          {allShown ? "Hide all" : "Show all"}
        </Stack.Toolbar.MenuAction>
      ) : (
        <Stack.Toolbar.MenuAction disabled>
          {isLoading
            ? "Loading calendars…"
            : "Connect a Google calendar in Settings"}
        </Stack.Toolbar.MenuAction>
      )}
    </Stack.Toolbar.Menu>
  );
}
