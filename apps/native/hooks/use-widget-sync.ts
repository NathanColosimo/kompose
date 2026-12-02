import {
  visibleCalendarsAtom,
  visibleCalendarsHydratedAtom,
} from "@kompose/state/atoms/visible-calendars";
import { useAtomValue } from "jotai";
import React from "react";
import { AppState } from "react-native";
import { syncWidgets } from "@/lib/widgets";

/**
 * Keeps the Home Screen widgets signed in as `userId` and showing the app's
 * calendars. It also redraws them each time the app is left, so a change made
 * in the app is on the Home Screen by the time the user sees it.
 */
export function useWidgetSync(userId: string | undefined) {
  const calendars = useAtomValue(visibleCalendarsAtom);
  const hydrated = useAtomValue(visibleCalendarsHydratedAtom);

  // `userId` is a dependency because signing in or out changes the cookie.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  React.useEffect(() => {
    if (!hydrated) {
      return;
    }
    // A failed sync leaves the widgets on what they had; nothing to show.
    const sync = () => syncWidgets(calendars).catch(console.warn);
    sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        sync();
      }
    });
    return () => subscription.remove();
  }, [calendars, hydrated, userId]);
}
