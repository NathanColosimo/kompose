import { readingNames } from "@kompose/plugins/metrics";
import type { DayMetrics } from "./atoms/day-data";
import { formatDuration } from "./temporal-utils";

const wholeNumber = (value: number) => Math.round(value).toLocaleString();
const percent = (value: number) => `${Math.round(value)}%`;

export function recoveryBand(score: number): "high" | "medium" | "low" {
  if (score >= 67) {
    return "high";
  }
  return score >= 34 ? "medium" : "low";
}

/** A day's numbers, grouped for the calendar's details view. */
export function dayMetricGroups(metrics: DayMetrics) {
  function row<Icon extends string | null>(
    key: keyof DayMetrics,
    icon: Icon,
    options: {
      format?: (value: number) => string;
      goal?: number;
      label?: string;
      unit?: string;
    } = {}
  ) {
    const amount = metrics[key];
    if (amount === undefined) {
      return null;
    }
    const { format = wholeNumber, goal } = options;
    return {
      amount,
      goal: goal === undefined ? undefined : format(goal),
      icon,
      key,
      label: options.label ?? readingNames[key],
      unit: options.unit,
      value: format(amount),
    };
  }

  return [
    [
      row("recovery_score", null, { format: percent }),
      row("strain", "Activity", { format: (value) => value.toFixed(1) }),
      row("sleep_performance", "Moon", { format: percent }),
      row("sleep_duration_min", "Timer", {
        format: formatDuration,
        label: "Time asleep",
      }),
    ],
    [
      row("energy_burned_kcal", "Flame"),
      row("energy_eaten_kcal", "Utensils", {
        goal: metrics.energy_target_kcal,
      }),
      row("steps", "Footprints"),
    ],
    [
      row("protein_g", "Beef", { goal: metrics.protein_target_g, unit: "g" }),
      row("carbohydrates_g", "Wheat", {
        goal: metrics.carbohydrates_target_g,
        unit: "g",
      }),
      row("fat_g", "Droplet", { goal: metrics.fat_target_g, unit: "g" }),
    ],
  ]
    .map((group) => group.filter((item) => item !== null))
    .filter((group) => group.length > 0);
}
