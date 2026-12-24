import { clockOptions } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";

/** "Nov 8": the short date the task rows and the editor's chips show. */
export function formatShortDate(date: Temporal.PlainDate): string {
  return date.toLocaleString(undefined, { day: "numeric", month: "short" });
}

/** "Wednesday, December 9". */
export function formatLongDay(date: Temporal.PlainDate): string {
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
}

export function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/**
 * A duration for VoiceOver ("1 hour 30 minutes"), where the compact "30m"
 * on screen would be read as meters.
 */
export function spokenDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return plural(rest, "minute");
  }
  return rest === 0
    ? plural(hours, "hour")
    : `${plural(hours, "hour")} ${plural(rest, "minute")}`;
}

export function plainTimeToDate(plainTime: Temporal.PlainTime): Date {
  const date = new Date();
  date.setHours(plainTime.hour, plainTime.minute, 0, 0);
  return date;
}

export function dateToPlainTime(date: Date): Temporal.PlainTime {
  return Temporal.PlainTime.from({
    hour: date.getHours(),
    minute: date.getMinutes(),
  });
}

export function formatPlainTime(time: Temporal.PlainTime): string {
  return time.toLocaleString(
    undefined,
    clockOptions({ hour: "numeric", minute: "2-digit" })
  );
}

/** "Wednesday, Dec 9 at 3:00 PM": a time picked on the calendar. */
export function formatSlot(
  day: Temporal.PlainDate,
  time: Temporal.PlainTime
): string {
  return day.toPlainDateTime(time).toLocaleString(
    undefined,
    clockOptions({
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "short",
      weekday: "long",
    })
  );
}
