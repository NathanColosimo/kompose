import type { Calendar } from "@kompose/google-cal/schema";
import type { GoogleAccount } from "@kompose/state/atoms/google-data";
import { calendarSelectionAtom } from "@kompose/state/atoms/google-data";
import { Stack } from "expo-router/stack";
import { useAtom } from "jotai";

export const calendarLabels = {
  account: ({ email, name }: GoogleAccount) => email || name || "Google",
  calendar: ({ summary }: Calendar) => summary ?? "Calendar",
  toggleAll: (allShown: boolean) => (allShown ? "Hide all" : "Show all"),
};

/**
 * A hook that returns the menu, not a component: `Stack.Toolbar.Menu` only
 * takes menus and actions as its direct children. The menu is made again
 * when a tick changes, which closes it, even for an item that asks to keep
 * it open.
 */
export function useCalendarsMenu(enabled: boolean) {
  const [
    { accounts, allShown, calendarsOf, emptyText, hasCalendars, isLoading },
    toggle,
  ] = useAtom(calendarSelectionAtom);
  if (!enabled) {
    return null;
  }

  return (
    <Stack.Toolbar.Menu icon="calendar.badge.checkmark" title="Calendars">
      {accounts.map((account) => (
        <Stack.Toolbar.Menu
          inline
          key={account.accountId}
          title={calendarLabels.account(account)}
        >
          {calendarsOf(account.accountId).map(
            ({ calendar, identifier, shown }) => (
              <Stack.Toolbar.MenuAction
                disabled={isLoading}
                isOn={shown}
                key={calendar.id}
                onPress={() => toggle(identifier)}
              >
                {calendarLabels.calendar(calendar)}
              </Stack.Toolbar.MenuAction>
            )
          )}
        </Stack.Toolbar.Menu>
      ))}
      {hasCalendars ? (
        <Stack.Toolbar.MenuAction
          disabled={isLoading}
          onPress={() => toggle("all")}
        >
          {calendarLabels.toggleAll(allShown)}
        </Stack.Toolbar.MenuAction>
      ) : (
        <Stack.Toolbar.MenuAction disabled>
          {emptyText}
        </Stack.Toolbar.MenuAction>
      )}
    </Stack.Toolbar.Menu>
  );
}
