import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { useAtomValue } from "jotai";
import React from "react";
import { AppState } from "react-native";
import { syncWidgets } from "@/lib/widgets";

/**
 * Hands the Home Screen widgets the session and the app's calendars each
 * time the app is left, so a change made in the app, signing in or out
 * included, is on the Home Screen by the time the user sees it.
 */
export function useWidgetSync() {
  const calendars = useAtomValue(visibleCalendarsAtom);

  React.useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        // A failed sync leaves the widgets on what they had; nothing to show.
        syncWidgets(calendars).catch(console.warn);
      }
    });
    return () => subscription.remove();
  }, [calendars]);
}
