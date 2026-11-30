import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/account-query-keys";
import { usePluginConnectionsQuery } from "@kompose/state/hooks/use-plugin-connections";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { hasAppleHealth, syncAppleHealth } from "@/lib/apple-health";

/**
 * While Apple Health is connected, sends its days to Kompose when the app
 * opens and each time it returns to the foreground. A connection that has
 * never received data gets all of HealthKit's history.
 */
export function useAppleHealthSync() {
  const queryClient = useQueryClient();
  const connection = usePluginConnectionsQuery().data?.find(
    ({ pluginId }) => pluginId === "apple-health"
  );
  const history = connection?.syncedAt === null ? "all" : "recent";
  const enabled = hasAppleHealth && connection !== undefined;

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const sync = () =>
      syncAppleHealth(history)
        // The next return to the foreground tries again.
        .catch((error: unknown) => console.log(error))
        // Settings shows when data last arrived, and a connection removed
        // on another device stops this.
        .finally(() =>
          queryClient.invalidateQueries({
            queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
          })
        );
    sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sync();
      }
    });
    return () => subscription.remove();
  }, [enabled, history, queryClient]);
}
