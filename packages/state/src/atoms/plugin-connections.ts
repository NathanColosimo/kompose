import type { AppRouterClient } from "@kompose/api/routers/index";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const PLUGIN_CONNECTIONS_QUERY_KEY = ["plugin-connections"] as const;

/** Every plugin the user connected, with its account's name and email. */
export function pluginConnectionsQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: () => orpc.plugins.connections(),
    queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
    // Linking and unlinking refetch at once.
    staleTime: 5 * 60 * 1000,
  };
}

export const pluginConnectionsQueryAtom = atomWithQuery((get) =>
  pluginConnectionsQueryOptions(getStateConfig(get).orpc)
);
