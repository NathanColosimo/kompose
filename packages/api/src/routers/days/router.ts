import { Database } from "@kompose/db";
import {
  activitySelectSchema,
  activityTable,
} from "@kompose/db/schema/activity";
import { connectionTable } from "@kompose/db/schema/connection";
import { dayMetricTable } from "@kompose/db/schema/day-metric";
import type { PluginId } from "@kompose/plugins";
import { pluginIds } from "@kompose/plugins";
import { implement } from "@orpc/server";
import { and, between, eq, inArray, isNull } from "drizzle-orm";
import { Array as Arr, Effect } from "effect";
import type { Temporal } from "temporal-polyfill";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { globalRateLimit } from "../../ratelimit";
import { publishToUser } from "../../realtime/sync";
import type { AppServices } from "../../runtime";
import { CronometerService } from "../cronometer/service";
import { WhoopService } from "../whoop/service";
import { daysContract } from "./contract";

const INSERT_ROWS = 5000;

const os = implement(daysContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

/**
 * A plugin that fetches its data stores the days of a read that it never
 * stored, before the read answers. Each runs on every read and finds the
 * user's own connections, so it does nothing for a user who has none. A new
 * plugin's goes here. See "Keeping the rows current" in documents/plugins.md.
 */
const readSyncs = new Map<
  PluginId,
  (
    userId: string,
    startDate: Temporal.PlainDate,
    endDate: Temporal.PlainDate
  ) => Effect.Effect<void, unknown, AppServices>
>([
  [
    "cronometer",
    (userId, startDate, endDate) =>
      CronometerService.use((cronometer) =>
        cronometer.syncMissing(userId, startDate, endDate)
      ),
  ],
  [
    "whoop",
    (userId, startDate, endDate) =>
      WhoopService.use((whoop) =>
        whoop.syncMissing(userId, startDate, endDate)
      ),
  ],
]);

export const daysRouter = os.router({
  list: os.list.effect(function* ({ context, input }) {
    const db = yield* Database;
    const userId = context.user.id;
    const { endDate, startDate } = input;

    // A plugin whose provider can't be reached still has its stored days.
    yield* Effect.forEach(
      readSyncs,
      ([pluginId, sync]) =>
        sync(userId, startDate, endDate).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("PLUGIN_READ_SYNC_FAILED", { cause, pluginId })
          )
        ),
      { concurrency: "unbounded", discard: true }
    );

    const [metricRows, activities] = yield* Effect.all(
      [
        db
          .select({
            date: dayMetricTable.date,
            metric: dayMetricTable.metric,
            pluginId: connectionTable.pluginId,
            value: dayMetricTable.value,
          })
          .from(dayMetricTable)
          .innerJoin(
            connectionTable,
            eq(dayMetricTable.connectionId, connectionTable.id)
          )
          .where(
            and(
              eq(connectionTable.userId, userId),
              between(
                dayMetricTable.date,
                startDate.toString(),
                endDate.toString()
              )
            )
          )
          .orderBy(dayMetricTable.date),
        db
          .select({
            activity: activityTable,
            pluginId: connectionTable.pluginId,
          })
          .from(activityTable)
          .innerJoin(
            connectionTable,
            eq(activityTable.connectionId, connectionTable.id)
          )
          .where(
            and(
              eq(connectionTable.userId, userId),
              between(
                activityTable.date,
                startDate.toString(),
                endDate.toString()
              )
            )
          )
          .orderBy(activityTable.startAt),
      ],
      { concurrency: "unbounded" }
    ).pipe(Effect.orDie);

    // Two plugins can report the same number for a day. The apps get one:
    // the row of the plugin that comes first in the list.
    const metrics = new Map<string, (typeof metricRows)[number]>();
    for (const row of metricRows) {
      const key = `${row.date} ${row.metric}`;
      const kept = metrics.get(key);
      if (
        !kept ||
        pluginIds.indexOf(row.pluginId) < pluginIds.indexOf(kept.pluginId)
      ) {
        metrics.set(key, row);
      }
    }

    return {
      activities: activities.map(({ activity, pluginId }) => {
        const { connectionId, externalId, endAt, startAt, ...rest } =
          activitySelectSchema.parse(activity);
        return {
          ...rest,
          endAt: endAt.toISOString(),
          pluginId,
          startAt: startAt.toISOString(),
        };
      }),
      metrics: [...metrics.values()],
    };
  }),

  write: os.write.effect(function* ({ context, errors, input }) {
    const db = yield* Database;
    const userId = context.user.id;
    const { endDate, metrics, pluginId, startDate } = input;

    yield* db
      .transaction((tx) =>
        Effect.gen(function* () {
          const [connection] = yield* tx
            .update(connectionTable)
            .set({ syncedAt: new Date().toISOString() })
            .where(
              and(
                eq(connectionTable.userId, userId),
                eq(connectionTable.pluginId, pluginId),
                isNull(connectionTable.accountId)
              )
            )
            .returning({ id: connectionTable.id });
          if (!connection) {
            // The phone sent data for a plugin the user never connected, or
            // has disconnected.
            return yield* Effect.fail(
              errors.NOT_FOUND({
                message: `The ${pluginId} plugin isn't connected.`,
              })
            );
          }
          // A metric with no number in the request keeps what is stored: the
          // phone reads one as empty when the user has refused access to it.
          yield* tx
            .delete(dayMetricTable)
            .where(
              and(
                eq(dayMetricTable.connectionId, connection.id),
                between(
                  dayMetricTable.date,
                  startDate.toString(),
                  endDate.toString()
                ),
                inArray(dayMetricTable.metric, [
                  ...new Set(metrics.map(({ metric }) => metric)),
                ])
              )
            );
          // Postgres takes 65,535 parameters in one statement.
          yield* Effect.forEach(
            Arr.chunksOf(metrics, INSERT_ROWS),
            (rows) =>
              tx.insert(dayMetricTable).values(
                rows.map((metric) => ({
                  ...metric,
                  connectionId: connection.id,
                  date: metric.date.toString(),
                }))
              ),
            { discard: true }
          );
        })
      )
      // A failed query, or the transaction failing to begin or commit.
      .pipe(
        Effect.catchTags({
          EffectDrizzleQueryError: Effect.die,
          SqlError: Effect.die,
        })
      );
    yield* publishToUser(userId, { payload: {}, type: "days" });
    return null;
  }),
});
