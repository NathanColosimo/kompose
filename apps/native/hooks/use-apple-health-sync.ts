import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/account-query-keys";
import { pluginConnectionsQueryAtom } from "@kompose/state/atoms/plugin-connections";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { AppState } from "react-native";
import { hasAppleHealth, syncAppleHealth } from "@/lib/apple-health";

const isAppleHealth = ({ pluginId }: PluginConnection) =>
  pluginId === "apple-health";

/**
 * While Apple Health is connected, sends its days to Kompose when the app
 * opens and each time it returns to the foreground. A connection that has
 * never received data gets all of HealthKit's history.
 */
export function useAppleHealthSync() {
  const queryClient = useQueryClient();
  const connections = useAtomValue(pluginConnectionsQueryAtom).data;
  const connected = hasAppleHealth && connections?.some(isAppleHealth) === true;

  useEffect(() => {
    if (!connected) {
      return;
    }
    const sync = () => {
      // Read when the sync starts: the first sync is what sets `syncedAt`.
      const connection = queryClient
        .getQueryData<PluginConnection[]>(PLUGIN_CONNECTIONS_QUERY_KEY)
        ?.find(isAppleHealth);
      if (!connection) {
        return;
      }
      syncAppleHealth(connection.syncedAt === null ? "all" : "recent")
        // The next return to the foreground tries again.
        .catch((error: unknown) => console.log(error))
        // Settings shows when data last arrived, and a connection removed
        // on another device stops this.
        .finally(() =>
          queryClient.invalidateQueries({
            queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
          })
        );
    };
    sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sync();
      }
    });
    return () => subscription.remove();
  }, [connected, queryClient]);
}
