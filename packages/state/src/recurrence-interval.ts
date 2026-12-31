const UNITS = {
  DAILY: "day",
  MONTHLY: "month",
  WEEKLY: "week",
  YEARLY: "year",
};

export function recurrenceIntervalUnit(
  frequency: keyof typeof UNITS,
  interval: number
): string {
  const unit = UNITS[frequency];
  return interval === 1 ? unit : `${unit}s`;
}
