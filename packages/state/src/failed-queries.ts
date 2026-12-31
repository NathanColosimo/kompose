import type { QueryClient } from "@tanstack/query-core";
import { onlineManager } from "@tanstack/query-core";

/**
 * Whether a query has nothing to show, as it failed or waits for the
 * connection. `isError` turns false each time the query is tried again, so a
 * message that followed it would come and go.
 */
export function hasFailedToLoad(query: {
  data: unknown;
  errorUpdateCount: number;
  isPaused: boolean;
}) {
  return (
    query.data === undefined && (query.errorUpdateCount > 0 || query.isPaused)
  );
}

/** Tries everything on screen that failed to load, or waits, again. */
export function retryFailedQueries(queryClient: QueryClient) {
  onlineManager.setOnline(true);
  return queryClient.refetchQueries(
    { predicate: ({ state }) => state.status === "error", type: "active" },
    { cancelRefetch: false }
  );
}
