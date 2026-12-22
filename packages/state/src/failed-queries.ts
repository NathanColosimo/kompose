import type { FetchStatus, QueryClient } from "@tanstack/query-core";

/**
 * Whether a query has nothing to show because it failed, or because it isn't
 * even tried: a browser that's offline puts it off. `isError` turns false
 * each time the query is tried again, so a message that followed it would
 * come and go.
 */
export function hasFailedToLoad(query: {
  data: unknown;
  errorUpdateCount: number;
  fetchStatus: FetchStatus;
}) {
  return (
    query.data === undefined &&
    (query.errorUpdateCount > 0 || query.fetchStatus === "paused")
  );
}

/** Tries everything on screen that failed to load again. */
export function retryFailedQueries(queryClient: QueryClient) {
  return queryClient.refetchQueries(
    { predicate: ({ state }) => state.status === "error", type: "active" },
    { cancelRefetch: false }
  );
}
