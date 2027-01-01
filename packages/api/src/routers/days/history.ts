import type { Transaction } from "@kompose/db";
import { Database } from "@kompose/db";
import { connectionTable } from "@kompose/db/schema/connection";
import { dayMetricTable } from "@kompose/db/schema/day-metric";
import type { PluginId } from "@kompose/plugins";
import type { SQL } from "drizzle-orm";
import { and, between, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { claimRecentSync } from "../../lib/recent-sync";
import { publishToUser } from "../../realtime/sync";

/** A connection's row as `syncMissingDays` reads it. */
export interface SyncedConnection {
  id: string;
  /** The first day stored, or null before the connection's first read. */
  syncedFrom: Temporal.PlainDate | null;
}

/** A provider replaces whole days, even when the last reading was deleted. */
export function deleteDayMetrics(
  tx: Transaction,
  {
    connectionId,
    startDate,
    endDate,
  }: {
    connectionId: string;
    startDate: Temporal.PlainDate;
    endDate: Temporal.PlainDate;
  }
) {
  return tx
    .delete(dayMetricTable)
    .where(
      and(
        eq(dayMetricTable.connectionId, connectionId),
        between(dayMetricTable.date, startDate, endDate)
      )
    );
}

export function upsertDayMetrics(
  tx: Transaction,
  metrics: (typeof dayMetricTable.$inferInsert)[]
) {
  if (metrics.length === 0) {
    return Effect.void;
  }
  return tx
    .insert(dayMetricTable)
    .values(metrics)
    .onConflictDoUpdate({
      set: { value: sql`excluded.value` },
      target: [
        dayMetricTable.connectionId,
        dayMetricTable.date,
        dayMetricTable.metric,
      ],
    });
}

/**
 * Calendar reads fill gaps in a plugin's history. Client connections refresh
 * recent days. Each plugin looks up its own connections and stores each range.
 */
export function makeDaySync<Connection extends SyncedConnection, E>(provider: {
  backfillDays: number;
  findConnections: (where: SQL) => Effect.Effect<Connection[], never, Database>;
  pluginId: PluginId;
  serviceName: string;
  sync: (
    connection: Connection,
    startDate: Temporal.PlainDate,
    endDate: Temporal.PlainDate
  ) => Effect.Effect<void, E, Database>;
}) {
  const { backfillDays, findConnections, pluginId, serviceName, sync } =
    provider;

  /**
   * Stores the days of a read that a connection has never synced.
   *
   * History starts `backfillDays` before today in UTC. After that, a read
   * that starts before `syncedFrom` fetches its own days, and never the
   * whole gap up to `syncedFrom`: a jump years back would otherwise fetch years
   * of records in one request. `syncedFrom` moves back only when the read's
   * days reach it, so days that were jumped to are fetched on each read until
   * the history reaches them.
   */
  const syncMissingDays = Effect.fn("Days.syncMissingDays")(function* (
    connection: Connection,
    startDate: Temporal.PlainDate,
    endDate: Temporal.PlainDate
  ) {
    const db = yield* Database;
    const setSyncedFrom = (day: Temporal.PlainDate) =>
      db
        .update(connectionTable)
        .set({ syncedFrom: day })
        .where(eq(connectionTable.id, connection.id))
        .pipe(Effect.orDie);

    let { syncedFrom } = connection;
    if (syncedFrom === null) {
      const today = Temporal.Now.plainDateISO("UTC");
      syncedFrom = today.subtract({ days: backfillDays });
      // Tomorrow in UTC, because east of UTC it can already be today.
      yield* sync(connection, syncedFrom, today.add({ days: 1 }));
      yield* setSyncedFrom(syncedFrom);
    }
    if (Temporal.PlainDate.compare(startDate, syncedFrom) >= 0) {
      return;
    }
    const reachesHistory =
      Temporal.PlainDate.compare(endDate, syncedFrom.subtract({ days: 1 })) >=
      0;
    yield* sync(connection, startDate, reachesHistory ? syncedFrom : endDate);
    if (reachesHistory) {
      yield* setSyncedFrom(startDate);
    }
  });

  const syncMissing = Effect.fn(`${serviceName}.syncMissing`)(function* (
    userId: string,
    startDate: Temporal.PlainDate,
    endDate: Temporal.PlainDate
  ) {
    const connections = yield* findConnections(
      eq(connectionTable.userId, userId)
    );
    for (const connection of connections) {
      yield* syncMissingDays(connection, startDate, endDate);
    }
  });

  const syncRecent = Effect.fn(`${serviceName}.syncRecent`)(function* (
    userId: string
  ) {
    yield* Effect.annotateCurrentSpan("userId", userId);
    // A connection with no history yet is left to its first read, which
    // stores it.
    const claimed = yield* claimRecentSync(
      userId,
      pluginId,
      isNotNull(connectionTable.syncedFrom)
    );
    if (claimed.length === 0) {
      return;
    }

    const connections = yield* findConnections(
      inArray(connectionTable.id, claimed)
    );
    const { endDate, startDate } = recentDays();
    for (const connection of connections) {
      yield* sync(connection, startDate, endDate);
    }
    yield* publishToUser(userId, { payload: {}, type: "days" });
  });

  return { syncMissing, syncRecent };
}

/**
 * The days a fetch of recent days covers. They end tomorrow in UTC, because
 * east of UTC it can already be today.
 */
function recentDays() {
  const today = Temporal.Now.plainDateISO("UTC");
  return {
    endDate: today.add({ days: 1 }),
    startDate: today.subtract({ days: 2 }),
  };
}
