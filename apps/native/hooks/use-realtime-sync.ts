import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import { addNetworkStateListener } from "expo-network";
import React from "react";
import { AppState } from "react-native";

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
}
