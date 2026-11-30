import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import { type OAuthPlugin, type Plugin, plugins } from "@kompose/plugins";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  LINKED_ACCOUNTS_QUERY_KEY,
  PLUGIN_CONNECTIONS_QUERY_KEY,
} from "../account-query-keys";
import { pluginConnectionsQueryAtom } from "../atoms/plugin-connections";
import { useStateConfig } from "../config";
import { formatScheduledAt } from "../temporal-utils";

/** One Settings section: a plugin and the user's connections to it. */
export interface PluginSection {
  connections: PluginConnection[];
  plugin: Plugin;
}

/** Every plugin the user connected, with its account's name and email. */
export function usePluginConnectionsQuery() {
  return useAtomValue(pluginConnectionsQueryAtom);
}

/**
 * Whether the user can link an account to the plugin now: never one the
 * phone feeds, and not a second account where the plugin allows one.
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
function lastDataReceived(syncedAt: string | null): string {
  if (syncedAt === null) {
    return "No data received yet.";
  }
  const timeZone = Temporal.Now.timeZoneId();
  const received = formatScheduledAt(
    Temporal.Instant.from(syncedAt).toZonedDateTimeISO(timeZone),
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
  const { authClient, orpc } = useStateConfig();
  const connectionsQuery = usePluginConnectionsQuery();

  const sections: PluginSection[] = plugins.map((plugin) => ({
    connections: (connectionsQuery.data ?? []).filter(
      (connection) => connection.pluginId === plugin.id
    ),
    plugin,
  }));

  /** Refetch after linking or unlinking. */
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: PLUGIN_CONNECTIONS_QUERY_KEY });
    // The calendar reads linked accounts directly.
    queryClient.invalidateQueries({ queryKey: LINKED_ACCOUNTS_QUERY_KEY });
  };

  const link = useMutation({ mutationFn: linkAccount, onSuccess: refresh });

  const unlink = useMutation({
    mutationFn: ({ accountId, id }: PluginConnection) =>
      accountId === null
        ? orpc.plugins.disconnect({ connectionId: id })
        : authClient.unlinkAccount({ accountId }),
    onSuccess: refresh,
  });

  return { connectionsQuery, link, refresh, sections, unlink };
}
