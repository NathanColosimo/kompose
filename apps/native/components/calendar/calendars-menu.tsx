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
 * "Calendars" in the Calendar tab's view menu: every calendar by Google
 * account, ticked while it shows. Choosing one shows or hides it at once,
 * and the choice is saved on the phone.
 *
 * A submenu, because iOS opens one at the touch. A sheet opened from a menu
 * starts 330 ms after the tap at best: iOS runs a menu item's action only
 * once the menu has finished closing. The cost is one calendar a visit: the
 * menu is made again when a tick changes, which closes it, even for an item
 * that asks to keep it open. A button of its own doesn't fit the bar: iOS
 * moves the fourth button into a "More" menu.
 * Nor can an item show its calendar's colour: an item's image is loaded
 * after iOS has copied the item into the menu, so it never shows.
 *
 * With nothing saved every calendar shows, and the first one chosen saves
 * every calendar but that one. So the calendars wait until every account's
 * list has loaded: a list of the calendars loaded so far would hide the
 * rest for good.
 *
 * A hook that returns the menu, not a component: `Stack.Toolbar.Menu` only
 * takes menus and actions as its direct children.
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
