import { formatDue, formatDuration } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";

// Kept, because making one takes about 0.2 ms in Hermes, and opening Month
// words over a thousand days.
const longDayFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  weekday: "long",
});

/** "Nov 8": the short date the task rows and the editor's chips show. */
export function formatShortDate(date: Temporal.PlainDate): string {
  return date.toLocaleString(undefined, { day: "numeric", month: "short" });
}

export function dueDetail(due: Temporal.PlainDate, today: Temporal.PlainDate) {
  return {
    isLate: Temporal.PlainDate.compare(due, today) < 0,
    label: formatDue(due, today),
  };
}

/** "Wednesday, December 9". */
export function formatLongDay(date: Temporal.PlainDate): string {
  return longDayFormat.format(date.toZonedDateTime("UTC").epochMilliseconds);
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

export function slotTime(minutes: number): Temporal.PlainTime {
  return Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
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
  return time.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * A length wheel's choices: 15-minute steps up to a day, plus `current`
 * when it is off-step (a 20-minute task from the web), so the wheel can
 * show it.
 */
export function durationOptionsFor(current: number) {
  const minutes = Array.from({ length: 96 }, (_, index) => (index + 1) * 15);
  if (!minutes.includes(current)) {
    minutes.push(current);
    minutes.sort((a, b) => a - b);
  }
  return minutes.map((total) => ({
    label: formatDuration(total),
    value: String(total),
  }));
}
