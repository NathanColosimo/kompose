import { pluginIds } from "@kompose/plugins";
import type { DayMetric } from "@kompose/plugins/metrics";
import { priorityMetric, readingNames } from "@kompose/plugins/metrics";
import {
  doublePrecision,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createSelectSchema } from "drizzle-orm/zod";
import { user } from "./auth";
import { connectionTable } from "./connection";
import { plainDate, plainDateSchema } from "./temporal";

/**
 * The numbers a plugin can report about a day. Kompose owns the names, and
 * each has one unit, so rows from two plugins compare directly. The units are
 * in documents/plugins.md.
 */
export type { DayMetric } from "@kompose/plugins/metrics";

// Drizzle needs nonempty tuples.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- both lists come from the fixed catalog
export const dayMetrics = Object.keys(readingNames) as [
  DayMetric,
  ...DayMetric[],
];
type Priority = ReturnType<typeof priorityMetric>;
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
export const priorityMetrics = [...new Set(dayMetrics.map(priorityMetric))] as [
  Priority,
  ...Priority[],
];

/**
 * One number about one day, from one connection: its recovery score, how
 * long the user slept. See documents/plugins.md.
 */
export const dayMetricTable = pgTable(
  "day_metric",
  {
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connectionTable.id, { onDelete: "cascade" }),
    /** The day the number is about, as the provider assigns it. */
    date: plainDate("date").notNull(),
    /** Text, not a Postgres enum, so a new metric needs no migration. */
    metric: text("metric", { enum: dayMetrics }).notNull(),
    value: doublePrecision("value").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.date, table.metric] }),
  ]
);

export const dayMetricSelectSchema = createSelectSchema(dayMetricTable, {
  date: () => plainDateSchema,
});

/** Preferences survive unlinking. Only the readings belong to a connection. */
export const metricPriorityTable = pgTable(
  "metric_priority",
  {
    metric: text("metric", { enum: priorityMetrics }).notNull(),
    sources: text("sources", { enum: pluginIds }).array().notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.metric] })]
);
