import type { DayData } from "@kompose/api/routers/days/contract";
import { atom } from "jotai";
import { Temporal } from "temporal-polyfill";
import AppleHealth from "@/modules/apple-health";
import { orpc } from "@/utils/orpc";

/** What Kompose reads from HealthKit, and the day metric each becomes. */
const quantities: {
  identifier: string;
  metric: DayData["metrics"][number]["metric"];
  unit: string;
}[] = [
  {
    identifier: "HKQuantityTypeIdentifierDietaryCarbohydrates",
    metric: "carbohydrates_g",
    unit: "g",
  },
  {
    identifier: "HKQuantityTypeIdentifierDietaryEnergyConsumed",
    metric: "energy_eaten_kcal",
    unit: "kcal",
  },
  {
    identifier: "HKQuantityTypeIdentifierDietaryFatTotal",
    metric: "fat_g",
    unit: "g",
  },
  {
    identifier: "HKQuantityTypeIdentifierDietaryProtein",
    metric: "protein_g",
    unit: "g",
  },
];

/** The days sent again on every sync, so a late or edited entry is caught. */
const RECENT_DAYS = 30;

/** Whether this device has Apple Health: false on Android. */
export const hasAppleHealth = AppleHealth !== null;

/**
 * Why this phone's last sync sent nothing, for Settings to show; null once a
 * sync sends numbers. Without it a sync that fails looks the same as one
 * that hasn't run.
 */
export const appleHealthSyncProblemAtom = atom<string | null>(null);

const NOTHING_TO_READ =
  "No nutrition came from Apple Health. Check there that Kompose can read it and that your food app writes it.";

/**
 * Shows HealthKit's permission sheet, the first time. HealthKit never says
 * what the user allowed, so this resolves either way.
 */
export async function requestAppleHealthAccess(): Promise<void> {
  await AppleHealth?.requestAuthorization(
    quantities.map(({ identifier }) => identifier)
  );
}

/**
 * Reads each day's totals from HealthKit and sends them to Kompose: the last
 * 30 days, or with `all`, everything HealthKit holds. Resolves to why nothing
 * was sent, or null when numbers were. See "Plugins the phone feeds" in
 * documents/plugins.md.
 */
export async function syncAppleHealth(
  history: "all" | "recent"
): Promise<string | null> {
  const health = AppleHealth;
  if (!health) {
    return null;
  }
  const today = Temporal.Now.plainDateISO();
  const readFrom =
    history === "all" ? null : today.subtract({ days: RECENT_DAYS - 1 });
  const metrics = (
    await Promise.all(
      quantities.map(async ({ identifier, metric, unit }) => {
        const sums = await health.dailySums(
          identifier,
          unit,
          readFrom?.toString() ?? null,
          today.toString()
        );
        return sums.map(({ date, value }) => ({
          date: Temporal.PlainDate.from(date),
          metric,
          value,
        }));
      })
    )
  ).flat();

  // HealthKit also reads as empty when the user refused access, and it
  // doesn't say which. So an empty read never deletes what is stored: nothing
  // is sent when every quantity is empty, and `days.write` leaves a metric
  // alone when it gets no number for it.
  if (metrics.length === 0) {
    return NOTHING_TO_READ;
  }
  const startDate =
    readFrom ??
    metrics.reduce((earliest, metric) =>
      Temporal.PlainDate.compare(metric.date, earliest.date) < 0
        ? metric
        : earliest
    ).date;
  // One write, so a history is stored in full or not at all.
  await orpc.days.write({
    endDate: today,
    metrics,
    pluginId: "apple-health",
    startDate,
  });
  return null;
}
