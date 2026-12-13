import { Database } from "@kompose/db";
import { connectionTable } from "@kompose/db/schema/connection";
import {
  dayMetrics,
  dayMetricTable,
  metricPriorityTable,
  priorityMetrics,
} from "@kompose/db/schema/day-metric";
import { pluginIds } from "@kompose/plugins";
import { nutritionTargets, priorityMetric } from "@kompose/plugins/metrics";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import { authed } from "../..";
import { publishToUser } from "../../realtime/sync";
import type { SourcePriority } from "./contract";

const os = authed.days;

export const readPriorities = Effect.fn("Days.readPriorities")(function* (
  userId: string
) {
  const db = yield* Database;
  const rows = yield* db
    .select({
      metric: metricPriorityTable.metric,
      sources: metricPriorityTable.sources,
    })
    .from(metricPriorityTable)
    .where(eq(metricPriorityTable.userId, userId))
    .pipe(Effect.orDie);
  // A source connected after the last edit goes behind the ranked sources.
  return new Map(
    rows.map(({ metric, sources }) => [
      metric,
      [...new Set([...sources, ...pluginIds])],
    ])
  );
});

// HealthKit can grant access to just some nutrients. Look across all stored
// days so paging the calendar or missing a day doesn't change the choices.
const reportedSources = Effect.fn("Days.reportedSources")(function* (
  userId: string
) {
  const db = yield* Database;
  const rows = yield* db
    .selectDistinct({
      metric: dayMetricTable.metric,
      pluginId: connectionTable.pluginId,
    })
    .from(dayMetricTable)
    .innerJoin(
      connectionTable,
      eq(dayMetricTable.connectionId, connectionTable.id)
    )
    .where(eq(connectionTable.userId, userId))
    .pipe(Effect.orDie);
  return priorityMetrics.flatMap((metric) => {
    const members = dayMetrics.filter(
      (name) => priorityMetric(name) === metric
    );
    const partialCoverage: NonNullable<SourcePriority["partialCoverage"]> = {};
    const sources = pluginIds.filter((id) => {
      const available = members.filter((name) =>
        rows.some((row) => row.pluginId === id && row.metric === name)
      );
      if (available.every((name) => name in nutritionTargets)) {
        return false;
      }
      if (available.length < members.length) {
        partialCoverage[id] = available;
      }
      return true;
    });
    return sources.length > 1 ? [{ metric, sources, partialCoverage }] : [];
  });
});

export const sourceProcedures = {
  sourcePriorities: os.sourcePriorities.effect(function* ({ context }) {
    const userId = context.user.id;
    const [choices, priorities] = yield* Effect.all(
      [reportedSources(userId), readPriorities(userId)],
      { concurrency: "unbounded" }
    );
    return choices.map((choice) => ({
      ...choice,
      sources: (priorities.get(choice.metric) ?? pluginIds).filter((id) =>
        choice.sources.includes(id)
      ),
    }));
  }),

  setSourcePriority: os.setSourcePriority.effect(function* ({
    context,
    input,
    errors,
  }) {
    const db = yield* Database;
    const userId = context.user.id;
    const { metrics, sources } = input;
    const choices = yield* reportedSources(userId);
    const selected = choices.filter((choice) =>
      metrics.includes(choice.metric)
    );
    const available = new Set(selected.flatMap((choice) => choice.sources));
    if (
      selected.length !== metrics.length ||
      (sources &&
        (sources.length !== available.size ||
          sources.some((id) => !available.has(id))))
    ) {
      return yield* Effect.fail(
        errors.BAD_REQUEST({
          message: "Metric sources changed. Refresh and try again.",
        })
      );
    }

    if (sources) {
      yield* db
        .insert(metricPriorityTable)
        .values(
          selected.map((choice) => ({
            metric: choice.metric,
            userId,
            sources: sources.filter((id) => choice.sources.includes(id)),
          }))
        )
        .onConflictDoUpdate({
          target: [metricPriorityTable.userId, metricPriorityTable.metric],
          set: { sources: sql`excluded.sources` },
        })
        .pipe(Effect.orDie);
    } else {
      yield* db
        .delete(metricPriorityTable)
        .where(
          and(
            eq(metricPriorityTable.userId, userId),
            inArray(metricPriorityTable.metric, metrics)
          )
        )
        .pipe(Effect.orDie);
    }
    yield* publishToUser(userId, { payload: {}, type: "days" });
    return null;
  }),
};
