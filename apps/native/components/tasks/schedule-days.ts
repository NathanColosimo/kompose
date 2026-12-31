import { Temporal } from "temporal-polyfill";

/**
 * "This weekend" is the coming Saturday, or today on a Saturday or Sunday.
 * "Next week" is the next Monday.
 */
export function scheduleDays(today: Temporal.PlainDate) {
  // `dayOfWeek` is 1 on Monday and 7 on Sunday.
  const daysToSaturday = Math.max(6 - today.dayOfWeek, 0);
  const daysToMonday = 8 - today.dayOfWeek;
  return [
    { date: today, icon: "sun.max", label: "Today" },
    { date: today.add({ days: 1 }), icon: "sunrise", label: "Tomorrow" },
    {
      date: today.add({ days: daysToSaturday }),
      icon: "sofa",
      label: "This weekend",
    },
    {
      date: today.add({ days: daysToMonday }),
      icon: "calendar",
      label: "Next week",
    },
    { date: null, icon: "tray", label: "No date" },
  ] as const;
}

export const OTHER_DAY_START_MINUTES = 9 * 60;

/** The latest half-hour default is 23:30. A tap can still pick 23:45. */
export function ceilHalfHourMinutes(minutes: number): number {
  return Math.min(Math.ceil(minutes / 30) * 30, 23 * 60 + 30);
}

export function defaultStartTime(
  day: Temporal.PlainDate,
  now: Temporal.PlainDateTime
): Temporal.PlainTime {
  const minutes = day.equals(now.toPlainDate())
    ? ceilHalfHourMinutes(now.hour * 60 + now.minute + 1)
    : OTHER_DAY_START_MINUTES;
  return Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
}
