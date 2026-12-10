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
 * A hook that returns the menu, not a component: `Stack.Toolbar.Menu` only
 * takes menus and actions as its direct children. The menu is made again
 * when a tick changes, which closes it, even for an item that asks to keep
 * it open.
 */
export function useCalendarsMenu() {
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

  return (
    <Stack.Toolbar.Menu icon="calendar.badge.checkmark" title="Calendars">
      {accounts.map(({ accountId, email, name }) => (
        <Stack.Toolbar.Menu
          inline
          key={accountId}
          title={email || name || "Google"}
        >
          {calendars
            .filter((entry) => entry.accountId === accountId)
            .map(({ calendar }) => (
              <Stack.Toolbar.MenuAction
                // With nothing saved, a choice saves every other calendar:
                // made while lists load, it would hide the rest for good.
                disabled={isLoading}
                isOn={isCalendarVisible(visible, accountId, calendar.id)}
                key={calendar.id}
                onPress={() =>
                  setVisibleCalendars((saved) =>
                    toggleCalendarSelection(saved ?? everyCalendar, {
                      accountId,
                      calendarId: calendar.id,
                    })
                  )
                }
              >
                {calendar.summary ?? "Calendar"}
              </Stack.Toolbar.MenuAction>
            ))}
        </Stack.Toolbar.Menu>
      ))}
      {everyCalendar.length === 0 ? (
        <Stack.Toolbar.MenuAction disabled>
          {isLoading
            ? "Loading calendars…"
            : "Connect a Google calendar in Settings"}
        </Stack.Toolbar.MenuAction>
      ) : (
        <Stack.Toolbar.MenuAction
          disabled={isLoading}
          // Nothing saved shows every calendar, also one added later.
          onPress={() => setVisibleCalendars(allShown ? [] : null)}
        >
          {allShown ? "Hide all" : "Show all"}
        </Stack.Toolbar.MenuAction>
      )}
    </Stack.Toolbar.Menu>
  );
}
