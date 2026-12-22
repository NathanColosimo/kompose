import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import type { OAuthPlugin, Plugin } from "@kompose/plugins";
import { plugins } from "@kompose/plugins";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { Temporal } from "temporal-polyfill";
import { refreshDayData } from "../atoms/day-data";
import { pluginConnectionsQueryAtom } from "../atoms/plugin-connections";
import { useStateConfig } from "../config";
import { retryFailedQueries } from "../failed-queries";
import { formatScheduledAt } from "../temporal-utils";

/** One Settings section: a plugin and the user's connections to it. */
export interface PluginSection {
  connections: PluginConnection[];
  plugin: Plugin;
}

/**
 * Whether the user can link a provider's account to the plugin now: only a
 * plugin that links one, and not a second account where the plugin allows
 * one.
 */
export function canLinkAccount(
  section: PluginSection
): section is PluginSection & { plugin: OAuthPlugin } {
  const { connections, plugin } = section;
  return (
    plugin.link === "oauth" &&
    (plugin.multipleAccounts || connections.length === 0)
  );
}

/** When a plugin the phone feeds last sent data, as Settings says it. */
function lastDataReceived(syncedAt: Temporal.Instant | null): string {
  if (syncedAt === null) {
    return "No data received yet.";
  }
  const timeZone = Temporal.Now.timeZoneId();
  const received = formatScheduledAt(
    syncedAt.toZonedDateTimeISO(timeZone),
    Temporal.Now.plainDateISO(timeZone)
  );
  return `Last data received ${received}.`;
}

/**
 * How Settings names a connection, and the line under the name. `detail` is
 * empty when an account's email is unknown.
 */
export function describeConnection(
  plugin: Plugin,
  connection: PluginConnection
): { detail: string; name: string } {
  if (plugin.link === "device") {
    return {
      detail: lastDataReceived(connection.syncedAt),
      name: "Your iPhone",
    };
  }
  return {
    detail:
      connection.status === "needs-reauth"
        ? "Kompose lost access. Reconnect to keep syncing."
        : connection.email,
    name: connection.name || `${plugin.name} account`,
  };
}

/**
 * The user's connections to each plugin, linking an account through
 * `linkAccount`, and unlinking a connection. See documents/plugins.md.
 */
export function usePluginConnections(
  /** Starts the provider's sign-in; resolves once it is done or under way. */
  linkAccount: (plugin: OAuthPlugin) => Promise<unknown>
) {
  const queryClient = useQueryClient();
  const { orpc } = useStateConfig();
  const connectionsQuery = useAtomValue(pluginConnectionsQueryAtom);

  const sections: PluginSection[] = plugins.map((plugin) => ({
    connections: (connectionsQuery.data ?? []).filter(
      (connection) => connection.pluginId === plugin.id
    ),
    plugin,
  }));

  /**
   * Refetch after linking or unlinking. Day data too: a connection's days
   * come and go with it. And what an account that had lost access failed to
   * load, for one that was reconnected.
   */
  const refresh = () => {
    refreshDayData(queryClient);
    retryFailedQueries(queryClient);
  };

  const link = useMutation({ mutationFn: linkAccount, onSuccess: refresh });

  const unlink = useMutation({
    mutationFn: ({ id }: PluginConnection) =>
      orpc.plugins.disconnect({ connectionId: id }),
    onSuccess: refresh,
  });

  /**
   * Signs in to Cronometer and connects it. Connecting again is how a
   * connection that lost access is reconnected.
   */
  const connectCronometer = useMutation({
    mutationFn: (credentials: { email: string; password: string }) =>
      orpc.cronometer.connect(credentials),
    onSuccess: refresh,
  });

  return {
    connectCronometer,
    connectionsQuery,
    link,
    refresh,
    sections,
    unlink,
  };
}
