import { Temporal } from "temporal-polyfill";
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
