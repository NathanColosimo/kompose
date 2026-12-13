import { pluginIds } from "@kompose/plugins";
import {
  date,
  doublePrecision,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createSelectSchema } from "drizzle-orm/zod";
import { user } from "./auth";
import { connectionTable } from "./connection";

/**
 * The numbers a plugin can report about a day. Kompose owns the names, and
 * each has one unit, so rows from two plugins compare directly. The units are
 * in documents/plugins.md.
 */
const individualMetrics = [
  "energy_burned_kcal",
  "recovery_score",
  "steps",
  "strain",
] as const;

const sleepMetrics = ["sleep_duration_min", "sleep_performance"] as const;
const nutritionTargets = [
  "energy_target_kcal",
  "carbohydrates_target_g",
  "fat_target_g",
  "protein_target_g",
] as const;
export const dayMetrics = [
  ...individualMetrics,
  ...sleepMetrics,
  "energy_eaten_kcal",
  "carbohydrates_g",
  "fat_g",
  "protein_g",
  ...nutritionTargets,
] as const;
export type DayMetric = (typeof dayMetrics)[number];

// A diary includes both intake and targets. A sleep score describes the
// same night's sleep as its duration. Choose each record as a whole.
export const priorityMetrics = [
  "nutrition_intake",
  "sleep",
  ...individualMetrics,
] as const;

export function priorityMetric(metric: DayMetric) {
  if (sleepMetrics.some((id) => id === metric)) {
    return "sleep";
  }
  return individualMetrics.find((id) => id === metric) ?? "nutrition_intake";
}

export function isNutritionTarget(metric: DayMetric) {
  return nutritionTargets.some((id) => id === metric);
}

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
    date: date("date", { mode: "string" }).notNull(),
    /** Text, not a Postgres enum, so a new metric needs no migration. */
    metric: text("metric", { enum: dayMetrics }).notNull(),
    value: doublePrecision("value").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.date, table.metric] }),
  ]
);

export const dayMetricSelectSchema = createSelectSchema(dayMetricTable);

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
