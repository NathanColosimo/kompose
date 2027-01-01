import { Database } from "@kompose/db";
import { connectionTable } from "@kompose/db/schema/connection";
import type { PluginId } from "@kompose/plugins";
import type { SQL } from "drizzle-orm";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";

/** The least time between two fetches of a connection's recent changes. */
const RECENT_SYNC_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Claims the fetch of what a plugin has new for a user, so clients that
 * connect together fetch once. Answers the IDs of the connections to fetch:
 * the active ones not fetched in the last 10 minutes.
 */
export const claimRecentSync = Effect.fn("claimRecentSync")(function* (
  userId: string,
  pluginId: PluginId,
  where?: SQL
) {
  const db = yield* Database;
  const claimed = yield* db
    .update(connectionTable)
    .set({ syncedAt: Temporal.Now.instant() })
    .where(
      and(
        eq(connectionTable.userId, userId),
        eq(connectionTable.pluginId, pluginId),
        eq(connectionTable.status, "active"),
        or(
          isNull(connectionTable.syncedAt),
          lt(
            connectionTable.syncedAt,
            Temporal.Now.instant().subtract({
              milliseconds: RECENT_SYNC_INTERVAL_MS,
            })
          )
        ),
        where
      )
    )
    .returning({ id: connectionTable.id })
    .pipe(Effect.orDie);
  return claimed.map(({ id }) => id);
});
