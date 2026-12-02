import { Database } from "@kompose/db";
import { connectionTable } from "@kompose/db/schema/connection";
import type { PluginId } from "@kompose/plugins";
import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";

/**
 * When a plugin that fetches its data fetches which days. Each plugin brings
 * its own `sync`, which fetches a range of days and stores it. See "Keeping
 * the rows current" in documents/plugins.md.
 */

/** The least time between two fetches of a connection's recent days. */
const RECENT_SYNC_INTERVAL_MS = 10 * 60 * 1000;

export function addDays(date: string, days: number): string {
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

/**
 * Stores the days of a read that a connection has never synced.
 *
 * A connection's first read stores the last `backfillDays` days. After that,
 * a read that starts before `syncedFrom` fetches its own days, and never the
 * whole gap up to `syncedFrom`: a jump years back would otherwise fetch years
 * of records in one request. `syncedFrom` moves back only when the read's
 * days reach it, so days that were jumped to are fetched on each read until
 * the history reaches them.
 */
export const syncMissingDays = <E, R>({
  backfillDays,
  connection,
  endDate,
  startDate,
  sync,
}: {
  backfillDays: number;
  connection: Pick<typeof connectionTable.$inferSelect, "id" | "syncedFrom">;
  endDate: string;
  startDate: string;
  sync: (startDate: string, endDate: string) => Effect.Effect<void, E, R>;
}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const setSyncedFrom = (day: string) =>
      db
        .update(connectionTable)
        .set({ syncedFrom: day })
        .where(eq(connectionTable.id, connection.id))
        .pipe(Effect.orDie);

    let { syncedFrom } = connection;
    if (syncedFrom === null) {
      const today = Temporal.Now.plainDateISO("UTC").toString();
      syncedFrom = addDays(today, -backfillDays);
      // Tomorrow in UTC, because east of UTC it can already be today.
      yield* sync(syncedFrom, addDays(today, 1));
      yield* setSyncedFrom(syncedFrom);
    }
    if (startDate >= syncedFrom) {
      return;
    }
    const reachesHistory = endDate >= addDays(syncedFrom, -1);
    yield* sync(startDate, reachesHistory ? syncedFrom : endDate);
    if (reachesHistory) {
      yield* setSyncedFrom(startDate);
    }
  }).pipe(Effect.withSpan("Days.syncMissingDays"));

/**
 * Claims the fetch of a user's recent days from a plugin, so clients that
 * connect together fetch once. Answers the IDs of the connections to fetch:
 * the active ones not fetched in the last 10 minutes. A connection with no
 * history yet is left to its first read, which stores it.
 */
export const claimRecentSync = Effect.fn("Days.claimRecentSync")(function* (
  userId: string,
  pluginId: PluginId
) {
  const db = yield* Database;
  const claimed = yield* db
    .update(connectionTable)
    .set({ syncedAt: new Date().toISOString() })
    .where(
      and(
        eq(connectionTable.userId, userId),
        eq(connectionTable.pluginId, pluginId),
        eq(connectionTable.status, "active"),
        isNotNull(connectionTable.syncedFrom),
        or(
          isNull(connectionTable.syncedAt),
          lt(
            connectionTable.syncedAt,
            new Date(Date.now() - RECENT_SYNC_INTERVAL_MS).toISOString()
          )
        )
      )
    )
    .returning({ id: connectionTable.id })
    .pipe(Effect.orDie);
  return claimed.map(({ id }) => id);
});

/**
 * The days a fetch of recent days covers. They end tomorrow in UTC, because
 * east of UTC it can already be today.
 */
export function recentDays() {
  const today = Temporal.Now.plainDateISO("UTC").toString();
  return { endDate: addDays(today, 1), startDate: addDays(today, -2) };
}
