import { calendarSelectionAtom } from "@kompose/state/atoms/google-data";
import { Stack } from "expo-router/stack";
import { useAtom } from "jotai";
import { BAR_ICONS } from "@/lib/bar-icons";

/**
 * A hook that returns the menu, not a component: `Stack.Toolbar.Menu` only
 * takes menus and actions as its direct children. The menu is made again
 * when a tick changes, which closes it, even for an item that asks to keep
 * it open.
 */
export function useCalendarsMenu() {
  const [{ accounts, allShown, calendarsOf, hasCalendars, isLoading }, toggle] =
    useAtom(calendarSelectionAtom);

  return (
    <Stack.Toolbar.Menu icon={BAR_ICONS.calendars} title="Calendars">
      {accounts.map(({ accountId, email, name }) => (
        <Stack.Toolbar.Menu
          inline
          key={accountId}
          title={email || name || "Google"}
        >
          {calendarsOf(accountId).map(({ calendar, identifier, shown }) => (
            <Stack.Toolbar.MenuAction
              disabled={isLoading}
              isOn={shown}
              key={calendar.id}
              onPress={() => toggle(identifier)}
            >
              {calendar.summary ?? "Calendar"}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      ))}
      {hasCalendars ? (
        <Stack.Toolbar.MenuAction
          disabled={isLoading}
          onPress={() => toggle("all")}
        >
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
