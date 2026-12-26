import { lostConnectionTextAtom } from "@kompose/state/atoms/connection";
import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import { addNetworkStateListener } from "expo-network";
import { useAtomValue } from "jotai";
import React from "react";
import { AccessibilityInfo, AppState } from "react-native";

export function useNativeRealtimeSync(userId?: string) {
  const [appState, setAppState] = React.useState(AppState.currentState);

  React.useEffect(() => {
    const subscription = AppState.addEventListener("change", setAppState);
    return () => {
      subscription.remove();
    };
  }, []);

  const checkConnection = useRealtimeSync({
    enabled: Boolean(userId),
    foreground: appState === "active",
    userId,
  });

  React.useEffect(() => {
    const subscription = addNetworkStateListener(({ isConnected }) => {
      if (isConnected) {
        checkConnection();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [checkConnection]);

  // Each tab's title shows it, so it's read out here, once.
  const { asOf, problem } = useAtomValue(lostConnectionTextAtom) ?? {};
  const announcement = asOf ? `${problem}, ${asOf}` : problem;
  React.useEffect(() => {
    if (announcement) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [announcement]);
}
