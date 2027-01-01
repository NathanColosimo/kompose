import type { WorkoutActivity } from "./atoms/day-data";
import { formatDuration } from "./temporal-utils";

type WorkoutDetails = WorkoutActivity["details"];

export type WorkoutStatKey =
  | "averageHeartRate"
  | "distance"
  | "elevationGain"
  | "energyBurned"
  | "maxHeartRate"
  | "strain";

interface WorkoutStat {
  /** On the block, number first: "13.8 strain", "792 cal.". */
  blockLabel: string;
  key: WorkoutStatKey;
  /** In the details list: "Avg heart rate". */
  name: string;
  /** Beside the icon in a short block: "13.8". */
  short: string;
  /** In the details list, beside its name: "142 bpm". */
  value: string;
}

/** Regions that measure distance in miles and feet. */
const MILE_REGIONS = new Set(["LR", "MM", "US"]);
const METERS_PER_MILE = 1609.344;
/** A region subtag, such as the "US" in "en-US". */
const REGION_PATTERN = /^[A-Z]{2}$/u;
const FEET_PER_METER = 3.28084;

/**
 * Whether to show miles and feet, from the locale's region ("en-US"). Read
 * from the locale string, since Hermes has no `Intl.Locale`.
 */
function usesMiles(): boolean {
  const { locale } = Intl.DateTimeFormat().resolvedOptions();
  const region = locale
    .split("-")
    .slice(1)
    .find((part) => REGION_PATTERN.test(part));
  return region !== undefined && MILE_REGIONS.has(region);
}

const wholeNumber = (value: number) => Math.round(value).toLocaleString();

function formatDistance(meters: number): string {
  const miles = usesMiles();
  const amount = miles ? meters / METERS_PER_MILE : meters / 1000;
  const unit = miles ? "mi" : "km";
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: amount < 10 ? 2 : 1 })} ${unit}`;
}

function formatElevation(meters: number): string {
  return usesMiles()
    ? `${wholeNumber(meters * FEET_PER_METER)} ft`
    : `${wholeNumber(meters)} m`;
}

/**
 * A workout's numbers, in the order a block shows them until it runs out of
 * room. Max heart rate is only in the details list: a block shows average.
 */
export function workoutStats(details: WorkoutDetails): WorkoutStat[] {
  const stats: WorkoutStat[] = [];
  if (details.strain !== null) {
    const strain = details.strain.toFixed(1);
    stats.push({
      blockLabel: `${strain} strain`,
      key: "strain",
      name: "Strain",
      short: strain,
      value: strain,
    });
  }
  if (details.energyBurnedKcal !== undefined) {
    const calories = wholeNumber(details.energyBurnedKcal);
    stats.push({
      blockLabel: `${calories} cal.`,
      key: "energyBurned",
      name: "Calories burned",
      short: calories,
      value: calories,
    });
  }
  if (details.averageHeartRate !== undefined) {
    const bpm = wholeNumber(details.averageHeartRate);
    stats.push({
      blockLabel: `${bpm} bpm avg`,
      key: "averageHeartRate",
      name: "Avg heart rate",
      short: bpm,
      value: `${bpm} bpm`,
    });
  }
  if (details.maxHeartRate !== undefined) {
    const bpm = wholeNumber(details.maxHeartRate);
    stats.push({
      blockLabel: `${bpm} bpm max`,
      key: "maxHeartRate",
      name: "Max heart rate",
      short: bpm,
      value: `${bpm} bpm`,
    });
  }
  // A distance or climb of 0 says nothing, so it's left out like a missing one.
  if (details.distanceMeters) {
    const distance = formatDistance(details.distanceMeters);
    stats.push({
      blockLabel: distance,
      key: "distance",
      name: "Distance",
      short: distance,
      value: distance,
    });
  }
  if (details.elevationGainMeters) {
    const elevation = formatElevation(details.elevationGainMeters);
    stats.push({
      blockLabel: elevation,
      key: "elevationGain",
      name: "Elevation gain",
      short: elevation,
      value: elevation,
    });
  }
  return stats;
}

/** The stats a block shows: all but max heart rate. */
export function workoutBlockStats(details: WorkoutDetails): WorkoutStat[] {
  return workoutStats(details).filter((stat) => stat.key !== "maxHeartRate");
}

interface HeartRateZone {
  /** The zone's part of the workout's recorded time, 0 to 1. */
  share: number;
  /** "12m". */
  time: string;
  /** 0 to 5. */
  zone: number;
}

/** "12m", or "<1m" for a positive time that rounds to zero minutes. */
function zoneTime(minutes: number): string {
  return minutes > 0 && minutes < 0.5
    ? "<1m"
    : formatDuration(Math.round(minutes));
}

/**
 * Time in each heart rate zone, zone 5 first as WHOOP lists them, or null
 * when there's no recorded time.
 */
export function heartRateZones(
  details: WorkoutDetails
): HeartRateZone[] | null {
  const minutes = details.heartRateZoneMinutes;
  if (!minutes) {
    return null;
  }
  const total = minutes.reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    return null;
  }
  return minutes
    .map((value, zone) => ({
      share: value / total,
      time: zoneTime(value),
      zone,
    }))
    .toReversed();
}
