import { Temporal } from "temporal-polyfill";

/**
 * The locale's clock style for time pickers: "12" where it shows AM/PM
 * ("4:30 PM"), "24" where it doesn't ("16:30"), so pickers match the
 * times the app shows elsewhere, which Intl formats the same way. iOS's
 * separate 24-Hour Time switch doesn't reach Intl, so neither follows it.
 */
export function localeTimeFormat(): "12" | "24" {
  const { hourCycle } = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
  }).resolvedOptions();
  return hourCycle === "h11" || hourCycle === "h12" ? "12" : "24";
}

/** A Temporal date as a local midnight Date, for Intl and the pickers. */
export function plainDateToDate(plainDate: Temporal.PlainDate): Date {
  return new Date(plainDate.year, plainDate.month - 1, plainDate.day);
}

/** "Nov 8": the short date the task rows and the editor's chips show. */
export function formatShortDate(date: Temporal.PlainDate): string {
  return date.toLocaleString(undefined, { day: "numeric", month: "short" });
}

function plural(count: number, unit: string): string {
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

export function dateToPlainDate(date: Date): Temporal.PlainDate {
  return Temporal.PlainDate.from({
    day: date.getDate(),
    month: date.getMonth() + 1,
    year: date.getFullYear(),
  });
}

/** A Temporal time on today's date, for the pickers. */
export function plainTimeToDate(plainTime: Temporal.PlainTime): Date {
  const date = new Date();
  date.setHours(plainTime.hour, plainTime.minute, 0, 0);
  return date;
}

export function dateToPlainTime(date: Date): Temporal.PlainTime {
  return Temporal.PlainTime.from({
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: 0,
  });
}

/** In the locale's hour cycle ("4:30 PM"), like the calendar block. */
export function formatPlainTime(time: Temporal.PlainTime): string {
  return time.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Today", "Tomorrow", "Yesterday", or "Wed, Dec 3" (with the year when it isn't this one). */
export function formatDayLabel(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
): string {
  const { days } = today.until(date);
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Tomorrow";
  }
  if (days === -1) {
    return "Yesterday";
  }
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    weekday: "short",
    year: date.year === today.year ? undefined : "numeric",
  });
}
