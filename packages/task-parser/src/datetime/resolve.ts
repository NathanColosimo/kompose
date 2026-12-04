/**
 * A parsed phrase + "now" → dates. Conventions (training/SPEC.md): a bare
 * weekday is the next one on or after today; "next <weekday>" the coming
 * one; bare hours 1-7 are pm; day parts start at 9/13/18/20h; a time
 * already past today with no day named is tomorrow.
 */
import { Temporal } from "temporal-polyfill";
import type { TaskRecurrence } from "../recurrence";
import type {
  DaySpec,
  MonthRule,
  Phrase,
  RepeatSpec,
  TimeSpec,
} from "./grammar";
import { holidayDate, nthWeekday } from "./holidays";
import type { Unit } from "./lexicon";
import { DAY_PARTS, TIME_UNITS } from "./lexicon";

interface When {
  date: Temporal.PlainDate;
  /** End of an explicit time range ("2-2:30pm"). */
  end: Temporal.PlainDateTime | null;
  recurrence: TaskRecurrence | null;
  /** Null when the phrase named a day but no time. */
  time: Temporal.PlainTime | null;
}

type Weekday = Extract<TaskRecurrence, { freq: "WEEKLY" }>["byDay"][number];
type SpecOf<T extends DaySpec["type"]> = Extract<DaySpec, { type: T }>;
const CODES: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

function dateIn(year: number, month: number, day: number) {
  return Temporal.PlainDate.from({ day, month, year });
}

const before = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
  Temporal.PlainDate.compare(a, b) < 0;

/** A rule over months, searched forward unless its month is fixed. */
function monthRuleDate(spec: MonthRule, from: Temporal.PlainDate) {
  const ref = spec.month;
  const named = "month" in ref;
  const fixed = named ? ref.year !== null : ref.months > 0;
  let month = named
    ? dateIn(
        ref.year ?? from.year + Number(ref.month < from.month),
        ref.month,
        1
      )
    : from.with({ day: 1 }).add({ months: ref.months });
  const step = named ? { years: 1 } : { months: 1 };
  for (let tries = 0; ; tries += 1) {
    const current = month;
    const days = spec.nths
      .map((nth) => occurrenceInMonth(current, nth, spec.day))
      .sort(Temporal.PlainDate.compare);
    const upcoming = days.find((date) => !before(date, from));
    if (upcoming) {
      return upcoming;
    }
    if (fixed || tries === 24) {
      // The grammar only produces rules with at least one ordinal.
      return days[0] as Temporal.PlainDate;
    }
    month = month.add(step);
  }
}

function occurrenceInMonth(
  month: Temporal.PlainDate,
  nth: number,
  kind: MonthRule["day"]
) {
  if (typeof kind === "number") {
    return nthWeekday(month.year, month.month, kind, nth);
  }
  if (kind === "calendar") {
    return month.with({ day: nth > 0 ? nth : month.daysInMonth });
  }
  const outside =
    nth > 0 ? month.subtract({ days: 1 }) : month.add({ months: 1 });
  return addBusinessDays(outside, nth);
}

function weekStart(today: Temporal.PlainDate, weeks: number) {
  return today.subtract({ days: today.dayOfWeek - 1 }).add({ weeks });
}

/** Look forward for a valid date, including Feb 29 across century years. */
function searchDate(
  firstMonth: Temporal.PlainDate,
  day: number,
  today: Temporal.PlainDate,
  step: "years" | "months",
  tries: number
) {
  let month = firstMonth;
  for (let i = 0; i < tries; i += 1) {
    if (day <= month.daysInMonth) {
      const date = month.with({ day });
      if (!before(date, today)) {
        return date;
      }
    }
    month = month.add({ [step]: 1 });
  }
  return null;
}

function resolveDate(
  { year, month, day }: SpecOf<"date">,
  today: Temporal.PlainDate
) {
  const first = dateIn(year ?? today.year, month, 1);
  return year === null
    ? searchDate(first, day, today, "years", 9)
    : fixedDay(first, day);
}

function fixedDay(month: Temporal.PlainDate, day: number) {
  return day <= month.daysInMonth ? month.with({ day }) : null;
}

function resolveWeekday(spec: SpecOf<"weekday">, today: Temporal.PlainDate) {
  if (spec.weeks !== undefined) {
    const date = weekStart(today, spec.weeks).add({
      days: spec.weekday - 1,
    });
    return before(date, today) ? date.add({ weeks: 1 }) : date;
  }
  let days = (spec.weekday - today.dayOfWeek + 7) % 7;
  if (spec.next && days === 0) {
    days = 7;
  }
  if (spec.after) {
    days += 7;
  }
  return today.add({ days });
}

function resolveMonthDay(
  { day, months }: SpecOf<"monthDay">,
  today: Temporal.PlainDate
) {
  const first = today.with({ day: 1 });
  return months === null
    ? searchDate(first, day, today, "months", 12)
    : fixedDay(first.add({ months }), day);
}

const WEEK_OFFSETS = { end: 6, late: 4, mid: 2, start: 0, whole: 0 };
const MONTH_DAYS = { end: 31, late: 31, mid: 15, start: 1, whole: 1 };

const YEAR_DAYS = {
  end: [12, 31],
  late: [12, 31],
  mid: [7, 1],
  start: [1, 1],
  whole: [1, 1],
} as const;

function resolveNamedMonth(
  spec: Extract<SpecOf<"period">, { unit: "namedMonth" }>,
  today: Temporal.PlainDate
) {
  const { month, part } = spec;
  const year = spec.year ?? today.year + Number(month < today.month);
  const day = MONTH_DAYS[part];
  const date = dateIn(year, month, day);
  if (spec.year !== null || !before(date, today)) {
    return date;
  }
  // A whole named month during that month starts today.
  return month === today.month && day === 1
    ? today
    : dateIn(year + 1, month, day);
}

function resolvePeriod(spec: SpecOf<"period">, today: Temporal.PlainDate) {
  const { unit, part } = spec;
  if (unit === "namedMonth") {
    return resolveNamedMonth(spec, today);
  }

  const { offset } = spec;
  let date: Temporal.PlainDate;
  if (unit === "week") {
    const monday = weekStart(today, offset);
    if (part === "workweekEnd" || part === "weekendEnd") {
      return monday.add({ days: part === "workweekEnd" ? 4 : 6 });
    }
    if (part === "weekend") {
      const days = (6 - today.dayOfWeek + 7) % 7;
      return today.add({ days: days || (offset ? 7 : 0) });
    }
    date = monday.add({ days: WEEK_OFFSETS[part] });
  } else if (unit === "quarter") {
    const month = Math.ceil(today.month / 3) * 3;
    const endMonth = today.with({ day: 1, month }).add({ months: 3 * offset });
    return endMonth.with({ day: endMonth.daysInMonth });
  } else if (unit === "month") {
    date = today
      .with({ day: 1 })
      .add({ months: offset })
      .with({ day: MONTH_DAYS[part] });
  } else {
    const [month, day] = YEAR_DAYS[part];
    date = dateIn(today.year + offset, month, day);
  }
  return before(date, today) ? today : date;
}

/** Move by weekdays, excluding the anchor and skipping Saturday and Sunday. */
function addBusinessDays(anchor: Temporal.PlainDate, days: number) {
  if (days === 0) {
    return anchor;
  }
  const { dayOfWeek } = anchor;
  const forward = days > 0;
  const weekend = dayOfWeek > 5;
  const edge = forward ? 5 : 8;
  const align = weekend ? edge - dayOfWeek : 0;
  // A weekend anchor sits just beyond the fifth weekday in either direction.
  const weekdayPosition = forward ? dayOfWeek - 1 : 5 - dayOfWeek;
  const position = weekend ? 4 : weekdayPosition;
  const count = Math.abs(days);
  const weekends = Math.floor((position + count) / 5);
  return anchor.add({ days: align + Math.sign(days) * (count + 2 * weekends) });
}

function resolveDay(
  spec: DaySpec,
  today: Temporal.PlainDate
): Temporal.PlainDate | null {
  switch (spec.type) {
    case "date":
      return resolveDate(spec, today);
    case "relative":
      return today.add({ days: spec.days });
    case "endOfDay":
      return today;
    case "weekday":
      return resolveWeekday(spec, today);
    case "monthDay":
      return resolveMonthDay(spec, today);
    case "offset":
      if (spec.unit === "businessDay") {
        return addBusinessDays(today, spec.amount);
      }
      return spec.unit === "hour" || spec.unit === "minute"
        ? null
        : today.add({ [`${spec.unit}s`]: spec.amount });
    case "period":
      return resolvePeriod(spec, today);
    case "holiday":
      return holidayDate(spec.name, spec.eve, spec.year, today, spec.weekday);
    case "monthRule":
      return monthRuleDate(spec, today);
    default:
      spec satisfies never;
      return null;
  }
}

/** A clock time, with am/pm inferred from the day part or the 1-7 pm rule. */
function clockOf(time: TimeSpec, part: Phrase["part"]): Temporal.PlainTime {
  const { meridiem } = time;
  let hour = time.hour % 24;
  if (meridiem !== "24") {
    const morning = part === "morning" || (part === "night" && hour <= 4);
    const afternoon = part ? !morning : hour >= 1 && hour <= 7;
    if (meridiem || part || afternoon) {
      hour =
        (hour % 12) +
        (meridiem === "pm" || (meridiem === null && afternoon) ? 12 : 0);
    }
  }
  const clock = Temporal.PlainTime.from({ hour, minute: time.minute });
  return time.minuteOffset === undefined
    ? clock
    : clock.add({ minutes: time.minuteOffset });
}

/**
 * Infer am/pm for bare range bounds so the end follows the start:
 * "11-1pm" starts at 11am; "9-5" ends at 5pm.
 */
function rangeOf(start: TimeSpec, end: TimeSpec, part: Phrase["part"]) {
  let startTime = clockOf(start, part);
  let endTime = clockOf(end, part);
  if (
    start.meridiem === null &&
    start.hour < 12 &&
    end.meridiem === "24" &&
    end.hour === 0
  ) {
    startTime = clockOf({ ...start, meridiem: "pm" }, part);
  } else if (
    start.meridiem === null &&
    (end.meridiem === "am" || end.meridiem === "pm")
  ) {
    const shared = clockOf({ ...start, meridiem: end.meridiem }, part);
    startTime =
      Temporal.PlainTime.compare(shared, endTime) <= 0
        ? shared
        : clockOf(
            { ...start, meridiem: end.meridiem === "pm" ? "am" : "pm" },
            part
          );
  } else if (
    end.meridiem === null &&
    Temporal.PlainTime.compare(endTime, startTime) <= 0 &&
    end.hour < 12
  ) {
    endTime = endTime.add({ hours: 12 });
  }
  return { end: endTime, time: startTime };
}

function toRecurrence(
  repeat: RepeatSpec,
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
): TaskRecurrence | null {
  if (repeat.unsupported || repeat.monthRule) {
    return null;
  }
  const count =
    repeat.count ?? (repeat.span ? countIn(repeat, date, repeat.span) : null);
  const until = repeat.until && resolveDay(repeat.until, today)?.toString();
  const end: { count?: number; until?: string } = {};
  if (count !== null) {
    end.count = count;
  } else if (until) {
    end.until = until;
  }
  const { freq, interval } = repeat;
  if (freq === "WEEKLY") {
    const days = repeat.byDay.length ? repeat.byDay : [date.dayOfWeek];
    const byDay = [...days]
      .sort((a, b) => a - b)
      .map((day) => CODES[day - 1] as Weekday);
    return { ...end, byDay, freq, interval };
  }
  return freq === "MONTHLY"
    ? { ...end, byMonthDay: repeat.byMonthDay ?? date.day, freq, interval }
    : { ...end, freq, interval };
}

/** Whether `date` is an occurrence of the rule (ignoring the interval). */
function matches(repeat: RepeatSpec, date: Temporal.PlainDate) {
  switch (repeat.freq) {
    case "WEEKLY":
      return repeat.byDay.length === 0 || repeat.byDay.includes(date.dayOfWeek);
    case "MONTHLY":
      return (
        repeat.byMonthDay === null ||
        date.day === Math.min(repeat.byMonthDay, date.daysInMonth)
      );
    default:
      return true;
  }
}

/** Occurrences in [first, first + span) (days counted up to ten years). */
function countIn(
  repeat: RepeatSpec,
  first: Temporal.PlainDate,
  span: { amount: number; unit: Unit }
) {
  const end = first.add({ [`${span.unit}s`]: Math.round(span.amount) });
  let count = 0;
  if (repeat.freq === "YEARLY") {
    // The first's date every `interval` years (Feb 29 falls back to the 28th).
    while (before(first.add({ years: count * repeat.interval }), end)) {
      count += 1;
    }
    return count;
  }
  // Days the rule leaves open are the first's: "every week" is on its weekday.
  const rule: RepeatSpec = {
    ...repeat,
    byDay: repeat.byDay.length > 0 ? repeat.byDay : [first.dayOfWeek],
    byMonthDay: repeat.byMonthDay ?? first.day,
  };
  let date = first;
  for (let guard = 0; before(date, end) && guard < 3660; guard += 1) {
    if (matches(rule, date) && onInterval(rule, first, date)) {
      count += 1;
    }
    date = date.add({ days: 1 });
  }
  return count;
}

function onInterval(
  repeat: RepeatSpec,
  first: Temporal.PlainDate,
  date: Temporal.PlainDate
) {
  if (repeat.interval === 1) {
    return true;
  }
  const days = first.until(date, { largestUnit: "days" }).days;
  switch (repeat.freq) {
    case "DAILY":
      return days % repeat.interval === 0;
    case "WEEKLY": {
      const weeks = Math.floor((days + first.dayOfWeek - 1) / 7);
      return weeks % repeat.interval === 0;
    }
    case "MONTHLY":
      return (
        ((date.year - first.year) * 12 + date.month - first.month) %
          repeat.interval ===
        0
      );
    default:
      return true;
  }
}

/** The start and end times a phrase names, or its day part's hour. */
function timesOf({ end, noTime, part, time }: Phrase) {
  if (time && end) {
    return rangeOf(time, end, part);
  }
  if (time) {
    return { end: null, time: clockOf(time, part) };
  }
  if (part && !noTime) {
    return {
      end: null,
      time: Temporal.PlainTime.from({ hour: DAY_PARTS[part] }),
    };
  }
  return { end: null, time: null };
}

/** "in 2 hours": now plus that much elapsed time (across DST), to the minute. */
function clockOffset(phrase: Phrase, now: Temporal.ZonedDateTime): When | null {
  const day = phrase.day;
  if (
    day?.type !== "offset" ||
    (day.unit !== "hour" && day.unit !== "minute")
  ) {
    return null;
  }
  if (day.upper !== undefined) {
    const milliseconds = TIME_UNITS[day.unit].minutes * 60_000;
    const dateAt = (amount: number) =>
      now
        .add({ milliseconds: Math.round(amount * milliseconds) })
        .toPlainDate();
    const date = dateAt(day.amount);
    return date.equals(dateAt(day.upper))
      ? { date, end: null, recurrence: null, time: null }
      : null;
  }
  const at = now
    .add({ [`${day.unit}s`]: day.amount })
    .toPlainDateTime()
    .with({ microsecond: 0, millisecond: 0, nanosecond: 0, second: 0 });
  return {
    date: at.toPlainDate(),
    end: null,
    recurrence: null,
    time: at.toPlainTime(),
  };
}

/** The named day, moved to its weekend or shifted ("a week from friday"). */
function shiftedDay(phrase: Phrase, today: Temporal.PlainDate) {
  let date = phrase.day ? resolveDay(phrase.day, today) : null;
  if (date && phrase.weekendOf) {
    // The Saturday of that day's weekend: the one before for Monday to
    // Wednesday (Labor Day), the one after for Thursday (Thanksgiving).
    const shift =
      { 1: -2, 2: -3, 3: -4, 4: 2, 5: 1, 6: 0, 7: -1 }[date.dayOfWeek] ?? 0;
    date = date.add({ days: shift });
  }
  if (date && phrase.shift) {
    date = date.add({ days: phrase.shift });
  }
  return date && addBusinessDays(date, phrase.businessShift);
}

/** "midnight" alone or tonight is the one at the end of today. */
function isMidnightAhead(phrase: Phrase) {
  return (
    (!phrase.day ||
      phrase.day.type === "relative" ||
      phrase.day.type === "endOfDay") &&
    phrase.time?.hour === 0 &&
    phrase.time.minuteOffset === undefined &&
    phrase.time.minute === 0 &&
    phrase.time.meridiem === "24"
  );
}

/** The end of a time range; past midnight when it's not after the start. */
function rangeEndAt(
  date: Temporal.PlainDate,
  time: Temporal.PlainTime | null,
  end: Temporal.PlainTime | null
) {
  if (!(end && time)) {
    return null;
  }
  const startAt = date.toPlainDateTime(time);
  const endAt = date.toPlainDateTime(end);
  return Temporal.PlainDateTime.compare(endAt, startAt) <= 0
    ? endAt.add({ days: 1 })
    : endAt;
}

/** Reads a phrase against `now` (in the user's zone). */
export function resolvePhrase(
  phrase: Phrase,
  now: Temporal.ZonedDateTime,
  repeatCutoff?: Temporal.PlainTime | null
): When | null {
  // A named day is the user's ("noon ET tomorrow"); a bare zoned time
  // ("3pm ET") is the next one there.
  const local =
    phrase.zone && !phrase.day ? now.withTimeZone(phrase.zone) : now;
  const today = local.toPlainDate();
  const repeat = phrase.repeat;
  if (phrase.needsDate && !phrase.day && !phrase.start && !repeat) {
    return null;
  }

  const { end, time } = timesOf(phrase);
  const offset = clockOffset(phrase, now);
  if (offset) {
    return offset;
  }

  const date = shiftedDay(phrase, today);
  if (phrase.day && !date) {
    return null;
  }
  const start = phrase.start ? resolveDay(phrase.start, today) : null;
  const context: Context = { date, end, local, start, time, today };
  const when = repeat
    ? resolveRepeat(phrase, repeat, context, repeatCutoff)
    : resolveOnce(phrase, context);
  return when && finish(when, phrase, now);
}

/** What a phrase's day and time come to, before its repeat or one-off rules. */
interface Context {
  /** The day named, shifted ("a week from friday"). */
  date: Temporal.PlainDate | null;
  end: Temporal.PlainTime | null;
  /** Now, in the zone of a bare zoned time ("3pm ET"). */
  local: Temporal.ZonedDateTime;
  /** Where a repeat (or the task) begins ("starting next week"). */
  start: Temporal.PlainDate | null;
  time: Temporal.PlainTime | null;
  today: Temporal.PlainDate;
}

/** A one-off phrase: its day (today when only a time is named) and time. */
function resolveOnce(phrase: Phrase, context: Context): When | null {
  const { end, local, time } = context;
  const named = context.date ?? context.start;
  if (!(named || time)) {
    return null;
  }
  let date = named ?? context.today;
  if (isMidnightAhead(phrase)) {
    date = date.add({ days: 1 });
  }
  if (named && time && phrase.time?.minuteOffset && !phrase.end) {
    // Undo the offset to see which day the clock wrapped from ("Jan 1 at
    // ten before 00:05" is Dec 31). Counting back from midnight stays on
    // the named day, as "midnight friday" is the end of Friday.
    const baseMinutes = time.hour * 60 + time.minute - phrase.time.minuteOffset;
    if (baseMinutes !== 24 * 60) {
      date = date.subtract({ days: Math.floor(baseMinutes / (24 * 60)) });
    }
  }
  // A time already past today, with no day named, is tomorrow's ("at 3"
  // at 5pm). "This afternoon" and "tonight" stay today.
  if (
    !named &&
    time &&
    !phrase.today &&
    !(phrase.part === "night" && !phrase.time) &&
    Temporal.PlainDateTime.compare(
      date.toPlainDateTime(time),
      local.toPlainDateTime()
    ) < 0
  ) {
    date = date.add({ days: 1 });
  }
  return { date, end: rangeEndAt(date, time, end), recurrence: null, time };
}

/**
 * What the day piece says about the rule: "monthly on the 15th", "every
 * year on mar 3", "every week starting monday". Fills in `rule` and
 * returns the yearly anchor and where to start looking.
 */
function applyDayToRule(
  day: DaySpec | null,
  rule: RepeatSpec,
  context: Context
): { from: Temporal.PlainDate; yearly: Temporal.PlainDate | null } {
  const { date, start, today } = context;
  let yearly: Temporal.PlainDate | null = null;
  let from = start ?? today;
  if (!day) {
    return { from, yearly };
  }
  if (
    rule.freq === "MONTHLY" &&
    day.type === "monthDay" &&
    rule.byMonthDay === null
  ) {
    rule.byMonthDay = day.day;
  } else if (rule.freq === "MONTHLY" && day.type === "monthRule") {
    rule.monthRule = day;
  } else if (rule.freq === "YEARLY" && date) {
    yearly = date;
  } else if (
    rule.freq === "WEEKLY" &&
    day.type === "weekday" &&
    rule.byDay.length === 0
  ) {
    rule.byDay = [day.weekday];
  } else if (date && !start) {
    from = date;
  }
  return { from, yearly };
}

/** The rule's first date on or after `from` that isn't `past`. */
function firstOccurrence(
  rule: RepeatSpec,
  from: Temporal.PlainDate,
  yearly: Temporal.PlainDate | null,
  past: (candidate: Temporal.PlainDate) => boolean
): Temporal.PlainDate | null {
  if (rule.monthRule) {
    const first = monthRuleDate(rule.monthRule, from);
    return past(first)
      ? monthRuleDate(rule.monthRule, first.add({ days: 1 }))
      : first;
  }
  if (yearly) {
    const anchor: SpecOf<"date"> = {
      day: yearly.day,
      month: yearly.month,
      type: "date",
      year: null,
    };
    const first = resolveDate(anchor, before(from, yearly) ? yearly : from);
    return first && past(first)
      ? resolveDate(anchor, first.add({ days: 1 }))
      : first;
  }
  let candidate = from;
  for (let guard = 0; guard < 800; guard += 1) {
    if (matches(rule, candidate) && !past(candidate)) {
      return candidate;
    }
    candidate = candidate.add({ days: 1 });
  }
  return null;
}

function resolveRepeat(
  phrase: Phrase,
  repeat: RepeatSpec,
  context: Context,
  repeatCutoff?: Temporal.PlainTime | null
): When | null {
  const { local, start, time, today } = context;
  const rule: RepeatSpec = { ...repeat, byDay: [...repeat.byDay] };
  const anchor = applyDayToRule(phrase.day, rule, context);
  let yearly = anchor.yearly;
  if (
    rule.freq === "MONTHLY" &&
    rule.byMonthDay === null &&
    phrase.start?.type === "monthDay"
  ) {
    rule.byMonthDay = phrase.start.day;
  }
  if (rule.freq === "YEARLY" && !yearly && start) {
    yearly = start;
  }
  // The first occurrence on or after `from` (and after now when it's today).
  const nowTime = local.toPlainTime();
  const occurrenceTime = time ?? repeatCutoff;
  const past = (candidate: Temporal.PlainDate) =>
    candidate.equals(today) &&
    occurrenceTime != null &&
    Temporal.PlainTime.compare(occurrenceTime, nowTime) < 0;
  const first = firstOccurrence(rule, anchor.from, yearly, past);
  if (!first) {
    return null;
  }
  const recurrence = toRecurrence(rule, first, today);
  return { date: first, end: null, recurrence, time };
}

/** Converts a time given in another zone back to the user's. */
function finish(when: When, phrase: Phrase, now: Temporal.ZonedDateTime): When {
  if (!(phrase.zone && when.time)) {
    return when;
  }
  const move = (dateTime: Temporal.PlainDateTime) =>
    dateTime
      .toZonedDateTime(phrase.zone as string)
      .withTimeZone(now.timeZoneId)
      .toPlainDateTime();
  const start = move(when.date.toPlainDateTime(when.time));
  const days = when.date.until(start.toPlainDate(), {
    largestUnit: "days",
  }).days;
  let recurrence = when.recurrence;
  // "weekdays at 6:30pm ET" from Sydney is Tuesday to Saturday there.
  if (days !== 0 && recurrence?.freq === "WEEKLY") {
    const shifted = recurrence.byDay.map(
      (code) => CODES[(CODES.indexOf(code) + days + 7) % 7] as Weekday
    );
    recurrence = {
      ...recurrence,
      byDay: shifted.sort((a, b) => CODES.indexOf(a) - CODES.indexOf(b)),
    };
  }
  if (days !== 0 && recurrence?.freq === "MONTHLY") {
    recurrence = { ...recurrence, byMonthDay: start.day };
  }
  return {
    ...when,
    date: start.toPlainDate(),
    end: when.end && move(when.end),
    recurrence,
    time: start.toPlainTime(),
  };
}
