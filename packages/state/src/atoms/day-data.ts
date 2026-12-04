import type { Activity, DayData } from "@kompose/api/routers/days/contract";
import { plugins } from "@kompose/plugins";
import type { QueryClient } from "@tanstack/query-core";
import { keepPreviousData } from "@tanstack/query-core";
import { atom } from "jotai";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";
import { formatDuration } from "../temporal-utils";
import { currentDateAtom } from "./current-date";
import {
  PLUGIN_CONNECTIONS_QUERY_KEY,
  pluginConnectionsQueryAtom,
} from "./plugin-connections";

export const DAY_DATA_QUERY_KEY = ["days"] as const;

/**
 * Reads the user's connections and day data again, after a plugin wrote or
 * a connection was added or removed. A request already out is dropped first:
 * it may have been answered before the change, and a first request's answer
 * would otherwise be kept as the fresh one.
 */
export async function refreshDayData(queryClient: QueryClient): Promise<void> {
  const queryKeys = [PLUGIN_CONNECTIONS_QUERY_KEY, DAY_DATA_QUERY_KEY];
  await Promise.all(
    queryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey }))
  );
  await Promise.all(
    queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
  );
}

/** One day's numbers, by metric. */
export type DayMetrics = Partial<
  Record<DayData["metrics"][number]["metric"], number>
>;
export type WorkoutActivity = Extract<Activity, { kind: "workout" }>;

const EMPTY_METRICS_BY_DAY = new Map<string, DayMetrics>();
const EMPTY_ACTIVITIES: Activity[] = [];

const dayDataPluginIds = new Set(
  plugins.filter((plugin) => plugin.dayData).map((plugin) => plugin.id)
);

/** Whether the user connected a plugin that records day data, such as WHOOP. */
export const hasDayDataAtom = atom((get) =>
  (get(pluginConnectionsQueryAtom).data ?? []).some((connection) =>
    dayDataPluginIds.has(connection.pluginId)
  )
);

/**
 * Month-anchored window with ±7 day padding so a week view straddling a
 * month boundary still has data for both months.
 */
const dayDataWindowAtom = atom((get) => {
  const currentDate = get(currentDateAtom);
  const startDate = currentDate
    .with({ day: 1 })
    .subtract({ days: 7 })
    .toString();
  const endDate = currentDate
    .with({ day: currentDate.daysInMonth })
    .add({ days: 7 })
    .toString();
  return { endDate, startDate };
});

const dayDataQueryAtom = atomWithQuery<DayData>((get) => {
  const { orpc } = getStateConfig(get);
  const { startDate, endDate } = get(dayDataWindowAtom);

  // Not held back until the connections answer: the server answers with
  // nothing for a user with no plugin that records day data.
  return {
    // The last month stays on screen while the next loads.
    placeholderData: keepPreviousData,
    queryFn: () => orpc.days.list({ endDate, startDate }),
    queryKey: [...DAY_DATA_QUERY_KEY, startDate, endDate] as const,
    staleTime: 10 * 60 * 1000,
  };
});

/**
 * Nothing once the last such plugin is unlinked, though its days may still
 * be cached. The query is read either way, so on app start it is requested
 * alongside the connections.
 */
const dayDataAtom = atom((get) => {
  const { data } = get(dayDataQueryAtom);
  return get(hasDayDataAtom) ? data : undefined;
});

/** Each day's numbers. Keys are dates in YYYY-MM-DD format. */
export const dayMetricsByDayAtom = atom((get) => {
  const data = get(dayDataAtom);
  if (!data) {
    return EMPTY_METRICS_BY_DAY;
  }
  const byDay = new Map<string, DayMetrics>();
  for (const { date, metric, value } of data.metrics) {
    const day = byDay.get(date) ?? {};
    day[metric] = value;
    byDay.set(date, day);
  }
  return byDay;
});

const activitiesAtom = atom(
  (get) => get(dayDataAtom)?.activities ?? EMPTY_ACTIVITIES
);

export const sleepsAtom = atom((get) =>
  get(activitiesAtom).filter((activity) => activity.kind === "sleep")
);

export const workoutsAtom = atom((get) =>
  get(activitiesAtom).filter((activity) => activity.kind === "workout")
);

/**
 * A calorie count for a day header too narrow for it in full: thousands with
 * one decimal ("2.3k"). A count under 1,000 is already short.
 */
export function shortCalories(value: number): string {
  return value < 1000
    ? String(Math.round(value))
    : `${(value / 1000).toFixed(1)}k`;
}

const formatWholeNumber = (value: number) => Math.round(value).toLocaleString();

/**
 * Every number of a day in words, for a screen reader: the header itself
 * has room for a few.
 */
export function describeDayMetrics(metrics: DayMetrics): string[] {
  const {
    carbohydrates_g: carbohydrates,
    carbohydrates_target_g: carbohydratesTarget,
    energy_burned_kcal: burned,
    energy_eaten_kcal: eaten,
    energy_target_kcal: energyTarget,
    fat_g: fat,
    fat_target_g: fatTarget,
    protein_g: protein,
    protein_target_g: proteinTarget,
    recovery_score: recovery,
    sleep_duration_min: slept,
    sleep_performance: sleepPerformance,
    steps,
    strain,
  } = metrics;
  /** "1,850", or "1,850 of 2,000" when the day has a target. */
  const ofTarget = (value: number, target: number | undefined) =>
    target === undefined
      ? formatWholeNumber(value)
      : `${formatWholeNumber(value)} of ${formatWholeNumber(target)}`;
  const sleepNeed =
    sleepPerformance === undefined ? "" : ` (${sleepPerformance}% of need)`;
  return [
    recovery === undefined ? null : `Recovery ${recovery}%`,
    strain === undefined ? null : `Strain ${strain.toFixed(1)}`,
    slept === undefined ? null : `Slept ${formatDuration(slept)}${sleepNeed}`,
    burned === undefined
      ? null
      : `Burned ${formatWholeNumber(burned)} calories`,
    eaten === undefined
      ? null
      : `Ate ${ofTarget(eaten, energyTarget)} calories`,
    steps === undefined ? null : `${formatWholeNumber(steps)} steps`,
    protein === undefined
      ? null
      : `${ofTarget(protein, proteinTarget)}g protein`,
    carbohydrates === undefined
      ? null
      : `${ofTarget(carbohydrates, carbohydratesTarget)}g carbs`,
    fat === undefined ? null : `${ofTarget(fat, fatTarget)}g fat`,
  ].filter((part) => part !== null);
}
