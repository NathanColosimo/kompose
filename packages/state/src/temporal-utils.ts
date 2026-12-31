import { Temporal } from "temporal-polyfill";

export function getSystemTimeZone(): string {
  return Temporal.Now.zonedDateTimeISO().timeZoneId;
}

export function todayPlainDate(
  timeZone = getSystemTimeZone()
): Temporal.PlainDate {
  return Temporal.Now.zonedDateTimeISO(timeZone).toPlainDate();
}

/**
 * The Sunday a week starts on, in both apps: Hermes has no `Intl.Locale` to
 * ask for the region's first weekday.
 */
export function weekOf(day: Temporal.PlainDate): Temporal.PlainDate {
  return day.subtract({ days: day.dayOfWeek % 7 });
}

export function startOfDayZoned(
  date: Temporal.PlainDate,
  timeZone: string
): Temporal.ZonedDateTime {
  return date.toZonedDateTime({
    plainTime: Temporal.PlainTime.from("00:00"),
    timeZone,
  });
}

/** Format a calendar hour using the locale's hour cycle. */
export function formatHourLabel(hour: number): string {
  const time = new Temporal.PlainTime(hour, 0);
  return time.toLocaleString(undefined, { hour: "numeric" });
}

/** A duration for display: 30 → "30m", 90 → "1h 30m", 120 → "2h". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest}m`;
  }
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * A shared Intl.DateTimeFormat for these options. Making one takes about
 * 0.2 ms in Hermes, and a calendar page turn formats over a hundred times.
 */
export function dateTimeFormat(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = `${locale}\n${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, options);
    formats.set(key, format);
  }
  return format;
}

function formatParts(
  parts: Intl.DateTimeFormatPart[],
  dropDayPeriod = false
): string {
  // Only a trailing AM/PM ("9:00 AM") can be dropped from the start; where
  // it leads ("오전 9:00") both ends keep it.
  const omitPeriod =
    dropDayPeriod &&
    parts.findLast((part) => part.type !== "literal")?.type === "dayPeriod";
  const kept = omitPeriod
    ? parts.filter((part) => part.type !== "dayPeriod")
    : parts;
  return kept
    .map((part) => part.value)
    .join("")
    .trim();
}

/**
 * Compare wall times across a single night, even if the clocks change.
 * Shorter overnight ranges ("11 PM – 7 AM") read fine without dates.
 */
function timeRange(start: Temporal.ZonedDateTime, end: Temporal.ZonedDateTime) {
  const nights = start
    .toPlainDate()
    .until(end.toPlainDate(), { largestUnit: "days" }).days;
  const withDate =
    nights > 1 ||
    (nights === 1 &&
      Temporal.PlainTime.compare(end.toPlainTime(), start.toPlainTime()) >= 0);
  return { start, end, sameDay: nights === 0, withDate };
}

const WHEN_DAY: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  weekday: "short",
};

/**
 * When an event happens, for a view without a grid around it: the day,
 * then the times ("Thu, Nov 12 · 9 – 10 AM"). One that ends on a later day
 * names both days ("Thu, Nov 12, 11 PM – Fri, Nov 13, 7 AM"); an end at
 * midnight still reads as the first day's.
 */
export function formatEventWhen(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  locale?: string
): string {
  const startDay = start.toPlainDate();
  const endDay = end.subtract({ nanoseconds: 1 }).toPlainDate();
  if (Temporal.PlainDate.compare(endDay, startDay) <= 0) {
    const day = startDay.toLocaleString(locale, WHEN_DAY);
    // Midnight to midnight is the whole day, even across a clock change.
    const range = timeRange(start, end);
    return range.withDate
      ? `${day} · All day`
      : `${day} · ${formatRange(range, locale)}`;
  }
  const at = (time: Temporal.ZonedDateTime) =>
    `${time.toPlainDate().toLocaleString(locale, WHEN_DAY)}, ${formatClockTimeWithPeriod(time, locale)}`;
  return `${at(start)} – ${at(end)}`;
}

/** A time with its AM/PM where the locale uses one ("11 PM", "7:30 AM"). */
function formatClockTimeWithPeriod(
  time: Temporal.ZonedDateTime,
  locale?: string
): string {
  return time.toLocaleString(locale, {
    hour: "numeric",
    minute: time.minute === 0 ? undefined : "2-digit",
  });
}

/** An all-day event's days, inclusive ("Thu, Nov 12 · All day"). */
export function formatAllDayWhen(
  first: Temporal.PlainDate,
  last: Temporal.PlainDate,
  locale?: string
): string {
  const firstText = first.toLocaleString(locale, WHEN_DAY);
  return Temporal.PlainDate.compare(last, first) > 0
    ? `${firstText} – ${last.toLocaleString(locale, WHEN_DAY)}`
    : `${firstText} · All day`;
}

/**
 * A compact time range in the locale's style, shared by web and mobile:
 * "10 AM – 12 PM" on the hour, "9:00 – 9:30 AM" within one half of the day,
 * times only for an overnight range ("11 PM – 7 AM"), and dates once the
 * range lasts a day or more ("Nov 6, 9 AM – Nov 8, 5 PM").
 */
export function formatTimeRange(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  /** Defaults to the runtime's locale. */
  locale?: string
): string {
  return formatRange(timeRange(start, end), locale);
}

function formatRange(
  { start, end, sameDay, withDate }: ReturnType<typeof timeRange>,
  locale?: string
): string {
  const format = dateTimeFormat(locale, {
    day: withDate ? "numeric" : undefined,
    month: withDate ? "short" : undefined,
    hour: "numeric",
    minute: start.minute === 0 && end.minute === 0 ? undefined : "2-digit",
    timeZone: start.timeZoneId,
  });
  const endParts = format.formatToParts(end.epochMilliseconds);
  const startParts = format.formatToParts(start.epochMilliseconds);
  // Say AM or PM once when both ends share it on the same day.
  const isPeriod = (part: Intl.DateTimeFormatPart) => part.type === "dayPeriod";
  const shared =
    sameDay &&
    startParts.find(isPeriod)?.value === endParts.find(isPeriod)?.value;
  return `${formatParts(startParts, shared)} – ${formatParts(endParts)}`;
}

/**
 * Hours and minutes without a trailing AM/PM ("10:25", "14:05"), for blocks
 * too narrow for the full time; the grid's hour labels give the half of day.
 */
export function formatClockTime(
  time: Temporal.ZonedDateTime,
  /** Defaults to the runtime's locale. */
  locale?: string
): string {
  const format = dateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: time.timeZoneId,
  });
  return formatParts(format.formatToParts(time.epochMilliseconds), true);
}

/** Both ends without a trailing AM/PM ("11:30 – 12:30"), for narrow blocks. */
export function formatClockRange(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  locale?: string
): string {
  return `${formatClockTime(start, locale)} – ${formatClockTime(end, locale)}`;
}

/**
 * The 15-minute line nearest a touch, clamped to the day. Touch has no hover
 * preview, so a press on or near an hour line lands on that hour.
 */
export function nearestSlotMinutes(minutes: number, step = 15): number {
  const snapped = Math.round(minutes / step) * step;
  return Math.max(0, Math.min(24 * 60 - step, snapped));
}

/**
 * "yesterday", "today" or "tomorrow" in the locale's words. Hermes (the iOS
 * and Android JS engine) has no Intl.RelativeTimeFormat, so it falls back to
 * English there rather than crashing the list.
 */
function relativeDayWord(daysAway: -1 | 0 | 1, locale?: string): string {
  if (typeof Intl.RelativeTimeFormat !== "function") {
    return { [-1]: "yesterday", 0: "today", 1: "tomorrow" }[daysAway];
  }
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    daysAway,
    "day"
  );
}

/**
 * The weekday within the coming week ("Sat"), else the date ("Nov 21"), so
 * days a week apart never read the same. In December "Jan 4" is clearly the
 * next one: another year is only named from half a year away.
 */
function formatNearDay(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate,
  days: number,
  locale?: string,
  clock?: string
): string {
  if (days > 0 && days < 7) {
    const weekday = date.toLocaleString(locale, { weekday: "short" });
    return clock ? `${weekday} ${clock}` : weekday;
  }
  const label = date.toLocaleString(locale, {
    day: "numeric",
    month: "short",
    ...(date.year === today.year || Math.abs(days) < 183
      ? {}
      : { year: "numeric" }),
  });
  return clock ? `${label}, ${clock}` : label;
}

/** "Yesterday", "Today", "Tomorrow", "Sat" or "Nov 21", with a `clock` after it if there is one. */
function formatPlannedDay(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate,
  locale?: string,
  clock?: string
): string {
  const { days } = today.until(date);
  if (days === -1 || days === 0 || days === 1) {
    const word = relativeDayWord(days, locale);
    const label = `${word.charAt(0).toLocaleUpperCase(locale)}${word.slice(1)}`;
    return clock ? `${label} ${clock}` : label;
  }
  return formatNearDay(date, today, days, locale, clock);
}

/**
 * When a scheduled task starts, for a list: "Yesterday 10:00 AM", "Tomorrow
 * 10:00 AM", "Sat 10:00 AM" or "Nov 21, 10:00 AM".
 */
export function formatScheduledAt(
  time: Temporal.ZonedDateTime,
  today: Temporal.PlainDate,
  locale?: string
): string {
  // Composed from parts: ICU versions join date and time differently
  // ("Nov 21, 10:00 AM" or "Nov 21 at 10:00 AM").
  const clock = time.toLocaleString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  return formatPlannedDay(time.toPlainDate(), today, locale, clock);
}

/**
 * When a task is planned, in a list: "Sat", "Sat 10:00 AM", or only the time
 * where the list says the day (`isDayListed`). A time with no day is today's.
 * Null also when its due date has passed too: beside that one, the plan would
 * push the tag off the row.
 */
export function formatPlan(
  {
    dueDate,
    startDate,
    startTime,
  }: {
    dueDate: Temporal.PlainDate | null;
    startDate: Temporal.PlainDate;
    startTime: Temporal.PlainTime | null;
  },
  today: Temporal.PlainDate,
  isDayListed: boolean
): string | null {
  const isPast = (day: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(day, today) < 0;
  if (dueDate && isPast(dueDate) && isPast(startDate)) {
    return null;
  }
  const clock = startTime?.toLocaleString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (isDayListed || (clock && startDate.equals(today))) {
    return clock ?? null;
  }
  return formatPlannedDay(startDate, today, undefined, clock);
}

/** "Due yesterday", "Due today", "Due Mon" or "Due Dec 28". */
export function formatDue(
  due: Temporal.PlainDate,
  today: Temporal.PlainDate,
  locale?: string
): string {
  const { days } = today.until(due);
  return days === -1 || days === 0 || days === 1
    ? `Due ${relativeDayWord(days, locale)}`
    : `Due ${formatNearDay(due, today, days, locale)}`;
}

interface EventRange {
  /**
   * The range's ends as moments, which its clock fields can't always tell:
   * in the hour a clock change repeats, 1:30 happens twice.
   * `moveEventStart` returns them given a zone, and reads them back while
   * they still match the clock fields.
   */
  end?: Temporal.ZonedDateTime;
  endDate: Temporal.PlainDate;
  endTime: Temporal.PlainTime | null;
  start?: Temporal.ZonedDateTime;
  startDate: Temporal.PlainDate;
  startTime: Temporal.PlainTime | null;
}

/** Move the start while preserving the event's duration or all-day span. */
export function moveEventStart(
  range: EventRange,
  next: { date?: Temporal.PlainDate; time?: Temporal.PlainTime },
  timeZone = "UTC"
): EventRange {
  const startDate = next.date ?? range.startDate;
  const startTime = next.time ?? range.startTime;
  if (!startTime) {
    const days = Math.max(
      0,
      range.startDate.until(range.endDate, { largestUnit: "days" }).days
    );
    return {
      startDate,
      startTime: null,
      endDate: startDate.add({ days }),
      endTime: null,
    };
  }
  // Clock fields alone cannot distinguish the two halves of a repeated DST hour.
  const at = (
    date: Temporal.PlainDate,
    time: Temporal.PlainTime,
    moment?: Temporal.ZonedDateTime
  ) =>
    moment?.timeZoneId === timeZone &&
    moment.toPlainDateTime().equals(date.toPlainDateTime(time))
      ? moment
      : date.toZonedDateTime({ plainTime: time, timeZone });
  const oldStart = at(
    range.startDate,
    range.startTime ?? startTime,
    range.start
  );
  let duration = Temporal.Duration.from({ minutes: 30 });
  if (range.endTime) {
    const oldEnd = at(range.endDate, range.endTime, range.end);
    const previousDuration = oldStart.until(oldEnd, { largestUnit: "hours" });
    if (previousDuration.sign >= 0) {
      duration = previousDuration;
    }
  }
  const start = at(startDate, startTime, oldStart);
  const end = start.add(duration);
  return {
    start,
    end,
    startDate: start.toPlainDate(),
    startTime: start.toPlainTime(),
    endDate: end.toPlainDate(),
    endTime: end.toPlainTime(),
  };
}

export function relativeDayLabel(days: number) {
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Tomorrow";
  }
  if (days === -1) {
    return "Yesterday";
  }
}

/** "Today", "Tomorrow", "Yesterday", or "Wed, Dec 3" (with the year when it isn't this one). */
export function formatDayLabel(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
): string {
  const { days } = today.until(date);
  const label = relativeDayLabel(days);
  if (label) {
    return label;
  }
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    weekday: "short",
    year: date.year === today.year ? undefined : "numeric",
  });
}

/** The date beside "Yesterday", "Today" or "Tomorrow" in a calendar list. */
export function dateForRelativeLabel(
  day: Temporal.PlainDate,
  daysAway: number
) {
  if (Math.abs(daysAway) > 1) {
    return null;
  }
  return day.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    weekday: "short",
  });
}

// Kept, because making one takes about 0.2 ms in Hermes, and opening Month
// words over a thousand days.
const longDayFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  weekday: "long",
});

/** "Wednesday, December 9". */
export function formatLongDay(date: Temporal.PlainDate): string {
  return longDayFormat.format(date.toZonedDateTime("UTC").epochMilliseconds);
}
