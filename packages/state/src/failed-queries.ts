import type { QueryClient } from "@tanstack/query-core";

/**
 * Whether a query has failed and has nothing to show. `isError` turns false
 * each time the query is tried again, so a message that followed it would
 * come and go.
 */
export function hasFailedToLoad(query: {
  data: unknown;
  errorUpdateCount: number;
}) {
  return query.data === undefined && query.errorUpdateCount > 0;
}

/** Tries everything on screen that failed to load again. */
export function retryFailedQueries(queryClient: QueryClient) {
  return queryClient.refetchQueries(
    { predicate: ({ state }) => state.status === "error", type: "active" },
    { cancelRefetch: false }
  );
}
