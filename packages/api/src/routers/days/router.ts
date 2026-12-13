import { Database } from "@kompose/db";
import {
  activitySelectSchema,
  activityTable,
} from "@kompose/db/schema/activity";
import { connectionTable } from "@kompose/db/schema/connection";
import { dayMetricTable } from "@kompose/db/schema/day-metric";
import type { PluginId } from "@kompose/plugins";
import { pluginIds } from "@kompose/plugins";
import { nutritionTargets, priorityMetric } from "@kompose/plugins/metrics";
import { and, between, eq, inArray, isNull } from "drizzle-orm";
import { Array as Arr, Effect } from "effect";
import { authed } from "../..";
import { pluginServers } from "../../plugin-servers";
import { publishToUser } from "../../realtime/sync";
import { readPriorities, sourceProcedures } from "./priorities";

const INSERT_ROWS = 5000;

const os = authed.days;

export const daysRouter = {
  ...sourceProcedures,
  list: os.list.effect(function* ({ context, input }) {
    const db = yield* Database;
    const userId = context.user.id;
    const { endDate, startDate } = input;

    // A plugin whose provider can't be reached still has its stored days.
    yield* Effect.forEach(
      Object.entries(pluginServers),
      ([pluginId, { syncMissingDays }]) =>
        syncMissingDays?.(userId, startDate, endDate).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("PLUGIN_READ_SYNC_FAILED", { cause, pluginId })
          )
        ) ?? Effect.void,
      { concurrency: "unbounded", discard: true }
    );

    const [metricRows, activities, priorities] = yield* Effect.all(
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
        readPriorities(userId),
      ],
      { concurrency: "unbounded" }
    ).pipe(Effect.orDie);

    // A target can accompany a diary but cannot win a day with no food.
    // Choose sources first so targets may arrive before or after their totals.
    const selected = new Map<string, PluginId>();
    for (const row of metricRows) {
      if (row.metric in nutritionTargets) {
        continue;
      }
      const metric = priorityMetric(row.metric);
      const key = `${row.date} ${metric}`;
      const kept = selected.get(key);
      const order = priorities.get(metric) ?? pluginIds;
      if (!kept || order.indexOf(row.pluginId) < order.indexOf(kept)) {
        selected.set(key, row.pluginId);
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
      metrics: metricRows.filter(
        (row) =>
          selected.get(`${row.date} ${priorityMetric(row.metric)}`) ===
          row.pluginId
      ),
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
};
