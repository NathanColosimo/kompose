import type { Temporal } from "temporal-polyfill";
/** Weeks start on Sunday: Hermes has no `Intl.Locale` to ask for the region's first weekday. */
export function weekOf(day: Temporal.PlainDate): Temporal.PlainDate {
  return day.subtract({ days: day.dayOfWeek % 7 });
}
