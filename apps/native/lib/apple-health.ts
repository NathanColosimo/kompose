import type { DayData } from "@kompose/api/routers/days/contract";
import { splitDayRange } from "@kompose/state/temporal-utils";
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
/** `days.write` takes at most 366 days. */
const DAYS_PER_WRITE = 365;

/** Whether this device has Apple Health: false on Android. */
export const hasAppleHealth = AppleHealth !== null;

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
 * 30 days, or with `all`, everything HealthKit holds. See "Plugins the phone
 * feeds" in documents/plugins.md.
 */
export async function syncAppleHealth(history: "all" | "recent") {
  const health = AppleHealth;
  if (!health) {
    return;
  }
  const today = Temporal.Now.plainDateISO();
  const readFrom =
    history === "all"
      ? null
      : today.subtract({ days: RECENT_DAYS - 1 }).toString();
  const metrics = (
    await Promise.all(
      quantities.map(async ({ identifier, metric, unit }) => {
        const sums = await health.dailySums(
          identifier,
          unit,
          readFrom,
          today.toString()
        );
        return sums.map(({ date, value }) => ({ date, metric, value }));
      })
    )
  ).flat();

  // HealthKit also reads as empty when the user refused access, and it
  // doesn't say which. So an empty read never deletes what is stored.
  const firstDate = metrics.map(({ date }) => date).sort()[0];
  if (firstDate === undefined) {
    return;
  }
  await Promise.all(
    splitDayRange(
      Temporal.PlainDate.from(readFrom ?? firstDate),
      today,
      DAYS_PER_WRITE
    ).map((range) => {
      const startDate = range.start.toString();
      const endDate = range.end.toString();
      return orpc.days.write({
        endDate,
        metrics: metrics.filter(
          ({ date }) => date >= startDate && date <= endDate
        ),
        pluginId: "apple-health",
        startDate,
      });
    })
  );
}
