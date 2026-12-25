import type { TaskRecurrence } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";

/** Map of RRULE day abbreviations to Temporal dayOfWeek (1=Monday, 7=Sunday) */
const DAY_MAP: Record<string, number> = {
  FR: 5,
  MO: 1,
  SA: 6,
  SU: 7,
  TH: 4,
  TU: 2,
  WE: 3,
};

/** How many a rule without an end gets: about a year of a weekly one. */
const OCCURRENCES_WITHOUT_END = 52;

/**
 * The most a rule may give, as its `count` allows. Each is a row of its own,
 * and the apps load all of a user's rows after every save: 1000 are 0.7 MB.
 */
const MAX_OCCURRENCES = 1000;

/** Why a series is too long to save, or null. The apps ask before they send. */
export function seriesTooLong(
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
): string | null {
  return generateOccurrences(recurrence, startDate).length > MAX_OCCURRENCES
    ? `This would repeat more than ${MAX_OCCURRENCES} times. Pick an earlier end date, or repeat it less often.`
    : null;
}

/**
 * Generate dates on or after startDate, up to the count or the inclusive until
 * date. An until date too far off gives one more than may be saved
 * (`seriesTooLong`).
 */
export function generateOccurrences(
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
): Temporal.PlainDate[] {
  const limit =
    recurrence.count ??
    (recurrence.until ? MAX_OCCURRENCES + 1 : OCCURRENCES_WITHOUT_END);

  const untilDate = recurrence.until
    ? Temporal.PlainDate.from(recurrence.until)
    : null;

  const occurrences: Temporal.PlainDate[] = [];

  switch (recurrence.freq) {
    case "DAILY":
      generateDaily(
        occurrences,
        startDate,
        recurrence.interval,
        limit,
        untilDate
      );
      break;
    case "WEEKLY":
      generateWeekly(
        occurrences,
        startDate,
        recurrence.interval,
        recurrence.byDay,
        limit,
        untilDate
      );
      break;
    case "MONTHLY":
      generateMonthly(
        occurrences,
        startDate,
        recurrence.interval,
        recurrence.byMonthDay,
        limit,
        untilDate
      );
      break;
    case "YEARLY":
      generateYearly(
        occurrences,
        startDate,
        recurrence.interval,
        limit,
        untilDate
      );
      break;
    default:
      throw new Error("Unsupported recurrence frequency");
  }

  return occurrences;
}

function shouldStop(
  occurrences: Temporal.PlainDate[],
  limit: number,
  current: Temporal.PlainDate,
  untilDate: Temporal.PlainDate | null
): boolean {
  if (occurrences.length >= limit) {
    return true;
  }
  if (untilDate && Temporal.PlainDate.compare(current, untilDate) > 0) {
    return true;
  }
  return false;
}

function generateDaily(
  occurrences: Temporal.PlainDate[],
  startDate: Temporal.PlainDate,
  interval: number,
  limit: number,
  untilDate: Temporal.PlainDate | null
): void {
  let current = startDate;

  while (!shouldStop(occurrences, limit, current, untilDate)) {
    occurrences.push(current);
    current = current.add({ days: interval });
  }
}

function generateWeekly(
  occurrences: Temporal.PlainDate[],
  startDate: Temporal.PlainDate,
  interval: number,
  byDay: string[],
  limit: number,
  untilDate: Temporal.PlainDate | null
): void {
  const targetDays = byDay
    .map((d) => DAY_MAP[d])
    .filter((d): d is number => d !== undefined)
    .sort((a, b) => a - b);

  // Find the Monday of the start week
  const startDayOfWeek = startDate.dayOfWeek;
  const weekStart = startDate.subtract({ days: startDayOfWeek - 1 });

  let currentWeekStart = weekStart;

  while (!shouldStop(occurrences, limit, currentWeekStart, untilDate)) {
    for (const dayOfWeek of targetDays) {
      const date = currentWeekStart.add({ days: dayOfWeek - 1 });

      if (Temporal.PlainDate.compare(date, startDate) < 0) {
        continue;
      }

      if (shouldStop(occurrences, limit, date, untilDate)) {
        return;
      }

      occurrences.push(date);
    }

    currentWeekStart = currentWeekStart.add({ weeks: interval });
  }
}

function generateMonthly(
  occurrences: Temporal.PlainDate[],
  startDate: Temporal.PlainDate,
  interval: number,
  byMonthDay: number,
  limit: number,
  untilDate: Temporal.PlainDate | null
): void {
  let currentMonth = startDate.with({ day: 1 });

  while (!shouldStop(occurrences, limit, currentMonth, untilDate)) {
    // Handle months with fewer days than byMonthDay
    const daysInMonth = currentMonth.daysInMonth;
    const actualDay = Math.min(byMonthDay, daysInMonth);
    const date = currentMonth.with({ day: actualDay });

    if (Temporal.PlainDate.compare(date, startDate) >= 0) {
      if (shouldStop(occurrences, limit, date, untilDate)) {
        return;
      }
      occurrences.push(date);
    }

    currentMonth = currentMonth.add({ months: interval });
  }
}

function generateYearly(
  occurrences: Temporal.PlainDate[],
  startDate: Temporal.PlainDate,
  interval: number,
  limit: number,
  untilDate: Temporal.PlainDate | null
): void {
  let current = startDate;

  while (!shouldStop(occurrences, limit, current, untilDate)) {
    occurrences.push(current);
    // Handle Feb 29 on non-leap years by using constrain
    current = current.add({ years: interval });
  }
}
