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
  // Cancellation reverts the read synchronously. Mark cached series stale
  // in the same turn so a newly opened editor can't reuse the old rule.
  void queryClient.cancelQueries({ queryKey });
  return queryClient.invalidateQueries({ queryKey, refetchType });
}
