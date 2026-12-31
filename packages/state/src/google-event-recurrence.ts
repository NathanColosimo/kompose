import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { RRuleTemporal } from "rrule-temporal";
import { Temporal } from "temporal-polyfill";
import { RECURRENCE_DAYS } from "./recurrence-days";

export type EventRecurrenceFrequency =
  | "none"
  | "custom"
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY"
  | "YEARLY";

type EventRecurrenceEnd =
  | { type: "none" }
  | { type: "until"; date: string }
  | { type: "count"; count: number };

export const GOOGLE_EVENT_WEEKDAYS: readonly {
  value: string;
  label: string;
}[] = RECURRENCE_DAYS;

const RULE_REFERENCE =
  Temporal.PlainDate.from("2000-01-01").toZonedDateTime("UTC");
const UNTIL_PART = /(?:^|;)UNTIL=(?<until>[^;]+)/u;
const SERIALIZED_UNTIL = /UNTIL=[^;]+/u;

/** What the repeat editors set on a rule; the rest of it is kept as is. */
export interface EventRecurrencePattern {
  /** BYDAY: weekdays ("MO"), or weekdays of the month ("2TU", "-1FR"). */
  byDay: string[];
  end: EventRecurrenceEnd;
  freq: EventRecurrenceFrequency;
  /** Every how many days, weeks, months or years (1: every one). */
  interval: number;
  /** BYMONTHDAY: days of the month ("15"; "-1" is the last). */
  monthDays: string[];
}

export function parseGoogleEventRecurrenceRule(
  rule?: string
): EventRecurrencePattern {
  if (!rule?.startsWith("RRULE:")) {
    return {
      byDay: [],
      end: { type: "none" },
      freq: "none",
      interval: 1,
      monthDays: [],
    };
  }

  try {
    const options = new RRuleTemporal({
      rruleString: rule,
      dtstart: RULE_REFERENCE,
      temporal: Temporal,
    }).options();
    let freq: EventRecurrenceFrequency = "custom";
    if (["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(options.freq)) {
      // These are the four frequencies the editors offer.
      freq = options.freq as EventRecurrenceFrequency;
    }
    const until = UNTIL_PART.exec(rule.slice(6))?.[1];
    let end: EventRecurrenceEnd = { type: "none" };
    if (until) {
      end = { type: "until", date: until };
    } else if (options.count) {
      end = { type: "count", count: options.count };
    }
    return {
      byDay: options.byDay ?? [],
      end,
      freq,
      interval: options.interval ?? 1,
      monthDays: (options.byMonthDay ?? []).map(String),
    };
  } catch {
    return {
      byDay: [],
      end: { type: "none" },
      freq: "custom",
      interval: 1,
      monthDays: [],
    };
  }
}

const PLAIN_WEEKDAY = /^[A-Z]{2}$/u;

/** A plain BYDAY weekday ("TU"), not a weekday of the month ("2TU"). */
function isPlainWeekday(code: string): boolean {
  return PLAIN_WEEKDAY.test(code);
}

/**
 * The pattern after picking frequency `to`. The same frequency changes
 * nothing (re-picking Monthly keeps "2nd Tuesday"). A new one starts at
 * every 1 (every 2 weeks, then Monthly, is every month) and keeps only the
 * days that mean something there: plain weekdays for Weekly ("2TU" isn't
 * valid weekly, and none left means the start's weekday), none otherwise.
 */
export function pickRecurrenceFrequency(
  pattern: EventRecurrencePattern,
  to: EventRecurrenceFrequency
): EventRecurrencePattern {
  if (pattern.freq === to) {
    return pattern;
  }
  return {
    ...pattern,
    byDay: to === "WEEKLY" ? pattern.byDay.filter(isPlainWeekday) : [],
    freq: to,
    interval: 1,
    monthDays: [],
  };
}

/** The rule for `pattern`, keeping `baseRule`'s other parts. */
export function buildGoogleEventRecurrenceRule(
  pattern: EventRecurrencePattern,
  /** The rule being edited, whose other parts are kept. */
  baseRule?: string
): string | null {
  const { byDay, end, freq, interval, monthDays } = pattern;
  if (freq === "none") {
    return null;
  }

  if (freq === "custom") {
    return baseRule ?? null;
  }

  const base = baseRule
    ? new RRuleTemporal({
        rruleString: baseRule,
        dtstart: RULE_REFERENCE,
        temporal: Temporal,
      })
    : undefined;
  const previous = base?.options();
  const frequencyChanged = previous?.freq !== freq;
  const daysChanged =
    byDay.join(",") !== (previous?.byDay ?? []).join(",") ||
    monthDays.join(",") !== (previous?.byMonthDay ?? []).join(",");
  const until =
    end.type === "until"
      ? new RRuleTemporal({
          rruleString: `RRULE:FREQ=DAILY;UNTIL=${end.date}`,
          dtstart: RULE_REFERENCE,
          temporal: Temporal,
        }).options().until
      : undefined;
  const rule = new RRuleTemporal({
    ...previous,
    dtstart: previous?.dtstart ?? RULE_REFERENCE,
    temporal: Temporal,
    freq,
    interval,
    byDay: weekOrdered(byDay),
    byMonthDay: monthDays.map(Number),
    byMonth: frequencyChanged ? undefined : previous?.byMonth,
    byYearDay: frequencyChanged ? undefined : previous?.byYearDay,
    byWeekNo: frequencyChanged ? undefined : previous?.byWeekNo,
    bySetPos: frequencyChanged || daysChanged ? undefined : previous?.bySetPos,
    count: end.type === "count" ? end.count : undefined,
    until,
  })
    .toString()
    .split("\n")
    .find((line) => line.startsWith("RRULE:"));
  // Google uses date-only UNTIL for all-day events; the library serializes UTC.
  return rule && end.type === "until"
    ? rule.replace(SERIALIZED_UNTIL, `UNTIL=${end.date}`)
    : (rule ?? null);
}

/** RRULE weekday codes by dayOfWeek (1 Monday to 7 Sunday). */
export const WEEKDAY_CODES = GOOGLE_EVENT_WEEKDAYS.map(
  (weekday) => weekday.value
);

const weekdayRank = (code: string) => WEEKDAY_CODES.indexOf(code.slice(-2));

/**
 * BYDAY codes in Monday-first order ("TH,MO" becomes "MO,TH").
 * A weekday of the month sorts by its weekday ("1FR" after "3MO").
 */
export function weekOrdered(days: string[]): string[] {
  return [...days].sort((a, b) => weekdayRank(a) - weekdayRank(b));
}

/** The BYDAY weekday `date` falls on: "TU". */
export function weekdayCodeOf(date: { dayOfWeek: number }): string {
  return WEEKDAY_CODES[date.dayOfWeek - 1] ?? "MO";
}

/** The controls follow Google Calendar's limits. Imported rules keep their values. */
export const MAX_REPEAT_INTERVAL = 99;
export const MAX_OCCURRENCES = 730;
export const DEFAULT_OCCURRENCES = 10;
export const WORKWEEK = WEEKDAY_CODES.slice(0, 5);

export function weeklySelection(byDay: string[], start: Temporal.PlainDate) {
  // With no days picked, a weekly series repeats on the start's weekday.
  const days = byDay.length > 0 ? byDay : [weekdayCodeOf(start)];
  return {
    days,
    toggle(day: string) {
      return days.includes(day)
        ? days.filter((value) => value !== day)
        : weekOrdered([...days, day]);
    },
  };
}

/** "-1FR" when `date` is the last Friday of its month; otherwise null. */
export function lastWeekdayOf(date: Temporal.PlainDate): string | null {
  return date.day + 7 > date.daysInMonth ? `-1${weekdayCodeOf(date)}` : null;
}

export function eventTimeZone(
  event: Pick<GoogleEvent, "start"> | undefined,
  fallback: string
): string {
  return event?.start?.timeZone ?? fallback;
}

export function untilDefaultDay(
  from: Temporal.PlainDate,
  timeZone: string
): Temporal.PlainDate {
  const today = Temporal.Now.plainDateISO(timeZone);
  return (Temporal.PlainDate.compare(from, today) > 0 ? from : today).add({
    months: 3,
  });
}

const isRule = (line: string) => line.startsWith("RRULE:");

/**
 * Whether a drop can split the series. Extra rules can't move to another day
 * with the pattern. The server moves the days it leaves out along, but for
 * those in UTC.
 */
export function canSplitGoogleSeries(
  recurrence: string[] | undefined,
  start: GoogleEvent["start"],
  changesDayOrKind: boolean,
  timeZone: string
): boolean {
  const [rule, ...others] = (recurrence ?? []).filter(
    (line) => !line.startsWith("EXDATE;")
  );
  if (
    !rule ||
    others.length > 0 ||
    !isRule(rule) ||
    rule.includes("COUNT=") ||
    (changesDayOrKind && rule.includes("UNTIL="))
  ) {
    return false;
  }
  try {
    const dtstart = start.dateTime
      ? Temporal.Instant.from(start.dateTime).toZonedDateTimeISO(
          start.timeZone ?? timeZone
        )
      : Temporal.PlainDate.from(start.date ?? "").toZonedDateTime("UTC");
    // A Monday-only rule starting on Tuesday would skip the dropped event.
    return new RRuleTemporal({
      rruleString: rule,
      dtstart,
      temporal: Temporal,
    }).matches(dtstart);
  } catch {
    return false;
  }
}

/** The series' RRULE line; Google may list EXDATE/RDATE lines with it. */
export function getPrimaryRecurrenceRule(
  recurrence: string[] | null | undefined
): string | undefined {
  return recurrence?.find(isRule);
}

/**
 * Replace the series' primary RRULE (the one the editors show), keeping
 * every other line: deleted occurrences stay deleted, and a series with
 * more than one RRULE (Mondays and Fridays as two rules) keeps the others.
 * Without a rule nothing repeats, so the whole list clears: EXDATE lines
 * alone aren't a series.
 */
export function setPrimaryRecurrenceRule(
  recurrence: string[] | null | undefined,
  rule: string | null
): string[] {
  if (!rule) {
    return [];
  }
  const lines = recurrence ?? [];
  const primary = lines.findIndex(isRule);
  return [rule, ...lines.filter((_, index) => index !== primary)];
}

export function isRecurringGoogleEvent(params: {
  event?: Pick<GoogleEvent, "recurringEventId" | "recurrence"> | null;
  masterRecurrence?: string[] | null;
}): boolean {
  return Boolean(
    params.event?.recurringEventId ||
    params.event?.recurrence?.length ||
    params.masterRecurrence?.length
  );
}

/** An original start alone can identify an occurrence when asking which events to change. */
export function eventNeedsScope(event: GoogleEvent): boolean {
  return isRecurringGoogleEvent({ event }) || Boolean(event.originalStartTime);
}

/**
 * What an occurrence's repeat row shows. While the series' rule can't be
 * used (loading, refreshing, or its refresh failed), the row still shows
 * the series' last known rule, a cached copy the form hasn't taken, for
 * display only (the form and a save keep their own). A repeat the user
 * changed shows as they set it, "doesn't repeat" included.
 */
export function occurrenceRepeatShown(params: {
  /** The user changed the repeat in this editor. */
  edited: boolean;
  /** The form's recurrence. */
  recurrence: string[];
  /** The series' cached recurrence, if any. */
  seriesRecurrence: string[] | undefined;
  /** The series' rule can't be used yet. */
  unusable: boolean;
}): string[] {
  if (!params.unusable || params.edited || params.recurrence.length > 0) {
    return params.recurrence;
  }
  return params.seriesRecurrence ?? [];
}

const comparableRules = (lines: string[]) =>
  JSON.stringify(lines.map(sortedRuleParts));

/**
 * Whether an editor's repeat now differs from the series' (what a save
 * sends): the user touched it and it isn't the series' own list, so a
 * change set back reads as unchanged.
 */
export function repeatChanged(params: {
  /** The user touched the repeat in this editor. */
  edited: boolean;
  recurrence: string[] | undefined;
  /** The series' recurrence (the event's own, or its master's). */
  source: string[];
}): boolean {
  return (
    params.edited &&
    comparableRules(params.recurrence ?? []) !== comparableRules(params.source)
  );
}

/**
 * "RRULE:BYDAY=MO,SU;FREQ=WEEKLY" for any order of its parts and of the
 * values in each, neither of which changes what the rule means.
 */
function sortedRuleParts(line: string): string {
  const colon = line.indexOf(":");
  if (colon === -1) {
    return line;
  }
  const parts = line
    .slice(colon + 1)
    .split(";")
    .map((part) => {
      const [name, values = ""] = part.split("=");
      return `${name}=${values.split(",").sort().join(",")}`;
    })
    .sort();
  return `${line.slice(0, colon + 1)}${parts.join(";")}`;
}

const RECURRENCE_DATE =
  /^(?<year>\d{4})(?<month>\d{2})(?<day>\d{2})(?:T(?<hour>\d{2})(?<minute>\d{2})(?<second>\d{2})Z)?$/u;

/** Read an UNTIL date for the repeat editor and label. */
export function recurrenceEndDay(
  value: string,
  timeZone: string
): Temporal.PlainDate | null {
  const match = RECURRENCE_DATE.exec(value);
  if (!match) {
    return null;
  }
  const [, year, month, day, hour, minute, second] = match;
  const date = `${year}-${month}-${day}`;
  try {
    return hour === undefined
      ? Temporal.PlainDate.from(date)
      : Temporal.Instant.from(`${date}T${hour}:${minute}:${second}Z`)
          .toZonedDateTimeISO(timeZone)
          .toPlainDate();
  } catch {
    return null;
  }
}

const DATE_SEPARATORS = /[-:]/gu;
/** Encode the end date picked in the repeat editor. */
export function recurrenceUntilValue(
  day: Temporal.PlainDate,
  allDay: boolean,
  timeZone: string
): string {
  if (allDay) {
    return day.toString().replace(DATE_SEPARATORS, "");
  }
  return day
    .toZonedDateTime({ plainTime: "23:59:59", timeZone })
    .toInstant()
    .toString({ smallestUnit: "second" })
    .replace(DATE_SEPARATORS, "");
}
