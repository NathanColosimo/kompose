import type { Activity, DayData } from "@kompose/api/routers/days/contract";
import { plugins } from "@kompose/plugins";
import type { QueryClient } from "@tanstack/query-core";
import { atom } from "jotai";
import { atomWithQuery } from "jotai-tanstack-query";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "../account-query-keys";
import { getStateConfig } from "../config";
import { formatDuration } from "../temporal-utils";
import { currentDateAtom } from "./current-date";
import { pluginConnectionsQueryAtom } from "./plugin-connections";

export const DAY_DATA_QUERY_KEY = ["days"] as const;

/**
 * Reads the user's connections and day data again, after a plugin wrote or
 * one was connected on another device. The connections decide whether day
 * data is fetched at all. A request already out is dropped first: it may
 * have been answered before the write, and a first request's answer would
 * otherwise be kept as the fresh one.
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

/**
 * The user's connections to plugins that record day data, such as WHOOP, as
 * one string for the query key. Empty when there are none, and then nothing
 * is fetched.
 */
const dayDataConnectionsAtom = atom((get) =>
  (get(pluginConnectionsQueryAtom).data ?? [])
    .filter((connection) => dayDataPluginIds.has(connection.pluginId))
    .map((connection) => connection.id)
    .sort()
    .join(",")
);

/** Whether the user connected a plugin that records day data. */
export const hasDayDataAtom = atom((get) => get(dayDataConnectionsAtom) !== "");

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
  const connections = get(dayDataConnectionsAtom);
  const { startDate, endDate } = get(dayDataWindowAtom);

  return {
    enabled: connections !== "",
    // The last month stays on screen while the next loads, but never
    // another set of connections'.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === connections ? previousData : undefined,
    queryFn: () => orpc.days.list({ endDate, startDate }),
    queryKey: [...DAY_DATA_QUERY_KEY, connections, startDate, endDate] as const,
    staleTime: 10 * 60 * 1000,
  };
});

const dayDataAtom = atom((get) =>
  get(hasDayDataAtom) ? get(dayDataQueryAtom).data : undefined
);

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

/** Whether a day has a number its header shows. */
export function hasDayStats(metrics: DayMetrics | undefined): boolean {
  return (
    metrics?.recovery_score !== undefined ||
    metrics?.strain !== undefined ||
    metrics?.sleep_duration_min !== undefined ||
    metrics?.energy_eaten_kcal !== undefined
  );
}

const formatWholeNumber = (value: number) => Math.round(value).toLocaleString();

/**
 * Every number of a day in words, for a tooltip or a screen reader: the
 * header itself has room for a few.
 */
export function describeDayMetrics(metrics: DayMetrics): string[] {
  const {
    carbohydrates_g: carbohydrates,
    energy_burned_kcal: burned,
    energy_eaten_kcal: eaten,
    fat_g: fat,
    protein_g: protein,
    recovery_score: recovery,
    sleep_duration_min: slept,
    sleep_performance: sleepPerformance,
    steps,
    strain,
  } = metrics;
  const sleepNeed =
    sleepPerformance === undefined ? "" : ` (${sleepPerformance}% of need)`;
  return [
    recovery === undefined ? null : `Recovery ${recovery}%`,
    strain === undefined ? null : `Strain ${strain.toFixed(1)}`,
    slept === undefined ? null : `Slept ${formatDuration(slept)}${sleepNeed}`,
    burned === undefined
      ? null
      : `Burned ${formatWholeNumber(burned)} calories`,
    eaten === undefined ? null : `Ate ${formatWholeNumber(eaten)} calories`,
    steps === undefined ? null : `${formatWholeNumber(steps)} steps`,
    protein === undefined ? null : `${formatWholeNumber(protein)}g protein`,
    carbohydrates === undefined
      ? null
      : `${formatWholeNumber(carbohydrates)}g carbs`,
    fat === undefined ? null : `${formatWholeNumber(fat)}g fat`,
  ].filter((part) => part !== null);
}
