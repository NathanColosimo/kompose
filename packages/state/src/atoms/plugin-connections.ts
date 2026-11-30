import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import { atomWithQuery } from "jotai-tanstack-query";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "../account-query-keys";
import { getStateConfig } from "../config";

/** Every plugin the user connected, with its account's name and email. */
export const pluginConnectionsQueryAtom = atomWithQuery<PluginConnection[]>(
  (get) => {
    const { orpc } = getStateConfig(get);
    return {
      queryFn: () => orpc.plugins.connections(),
      queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
      // Like the linked accounts list. Linking and unlinking refetch at once.
      staleTime: 5 * 60 * 1000,
    };
  }
);
