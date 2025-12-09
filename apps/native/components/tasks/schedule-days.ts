import { Temporal } from "temporal-polyfill";

/**
 * The days the Schedule menu offers for the selected tasks, counted from
 * `today`. "This weekend" is the coming Saturday, or today on a Saturday or
 * Sunday. "Next week" is the next Monday. A `date` of null is no date, which
 * puts a task back in the Inbox.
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

/**
 * The time "Add time" gives a task that starts on `day`. Today it is the
 * next half hour, 11:30 PM at the latest. On any other day it is 9:00 AM:
 * the time it is now says nothing about when on another day.
 */
export function defaultStartTime(
  day: Temporal.PlainDate,
  now: Temporal.PlainDateTime
): Temporal.PlainTime {
  if (!day.equals(now.toPlainDate())) {
    return Temporal.PlainTime.from("09:00");
  }
  const minutes = Math.min(
    Math.ceil((now.hour * 60 + now.minute + 1) / 30) * 30,
    23 * 60 + 30
  );
  return Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
}
