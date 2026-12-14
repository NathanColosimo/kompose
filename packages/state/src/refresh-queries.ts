import type { QueryClient, QueryKey } from "@tanstack/query-core";

/**
 * TanStack reuses an in-flight first read even on invalidation. Cancel it
 * first so an answer from before the change can't be kept as fresh.
 */
export function refreshQueries(
  queryClient: QueryClient,
  queryKey: QueryKey,
  refetchType: "active" | "all" = "active"
) {
  const fetching = queryClient
    .getQueryCache()
    .findAll({ queryKey, fetchStatus: "fetching" });
  for (const query of fetching) {
    if (query.isActive() || query.state.data !== undefined) {
      query.cancel({ revert: true });
    } else if (refetchType === "all") {
      // TanStack skips an unobserved first fetch even with refetchType "all".
      query.cancel({ silent: true });
      query.fetch().catch(() => undefined);
    } else {
      // Keep the inactive read, but success clears its stale flag. Restore
      // it on arrival and refresh only if the view has reopened.
      query.promise?.then(
        () =>
          queryClient.invalidateQueries(
            { predicate: (candidate) => candidate === query },
            { cancelRefetch: false }
          ),
        () => undefined
      );
    }
  }
  return queryClient.invalidateQueries({ queryKey, refetchType });
}
