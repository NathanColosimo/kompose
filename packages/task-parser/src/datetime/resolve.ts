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
  /** "all day": the whole day, explicitly. */
  allDay?: boolean;
  date: Temporal.PlainDate;
  /** End of an explicit time range ("2-2:30pm", "fri 6pm to sun 2pm"). */
  end: Temporal.PlainDateTime | null;
  /** The last of a range of days ("dec 19-21"). */
  lastDay?: Temporal.PlainDate;
  recurrence: TaskRecurrence | null;
  /** Null when the phrase named a day but no time. */
  time: Temporal.PlainTime | null;
}

type Weekday = Extract<TaskRecurrence, { freq: "WEEKLY" }>["byDay"][number];
type SpecOf<T extends DaySpec["type"]> = Extract<DaySpec, { type: T }>;
const CODES: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** `days` after Monday, from -7 on. */
const codeAfterMonday = (days: number) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the remainder is a day of the week
  CODES[(days + 7) % 7] as Weekday;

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
  const month = named
    ? dateIn(
        ref.year ?? from.year + Number(ref.month < from.month),
        ref.month,
        1
      )
    : from.with({ day: 1 }).add({ months: ref.months });
  const occurrences = (inMonth: Temporal.PlainDate) =>
    spec.nths
      .map((nth) => occurrenceInMonth(inMonth, nth, spec.day))
      .sort((a, b) => Temporal.PlainDate.compare(a, b));
  const days = occurrences(month);
  const upcoming = days.find((date) => !before(date, from));
  if (upcoming) {
    return upcoming;
  }
  const next = fixed
    ? days
    : occurrences(month.add(named ? { years: 1 } : { months: 1 }));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every month rule has at least one ordinal
  return next[0] as Temporal.PlainDate;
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

/** Look ahead a month at a time for "the 31st", a year for "Feb 29".
 * A date with a fixed year or month offset gets exactly one attempt. */
function calendarDate(
  spec: SpecOf<"date" | "monthDay">,
  today: Temporal.PlainDate
) {
  const named = spec.type === "date";
  const fixed = named ? spec.year !== null : spec.months !== null;
  let month = named
    ? dateIn(spec.year ?? today.year, spec.month, 1)
    : today.with({ day: 1 }).add({ months: spec.months ?? 0 });
  // Eight years can separate leap days across a century boundary.
  for (let i = 0; i < 9; i += 1) {
    if (spec.day <= month.daysInMonth) {
      const date = month.with({ day: spec.day });
      if (fixed || !before(date, today)) {
        return date;
      }
    }
    if (fixed) {
      return null;
    }
    month = month.add(named ? { years: 1 } : { months: 1 });
  }
  return null;
}

function resolveWeekday(spec: SpecOf<"weekday">, today: Temporal.PlainDate) {
  const delta = spec.weekday - today.dayOfWeek;
  if (spec.weeks !== undefined) {
    const days = delta + 7 * spec.weeks;
    return today.add({ days: days < 0 ? days + 7 : days });
  }
  const ahead = (delta + 7) % 7;
  const weeks = Number(spec.next && ahead === 0) + Number(spec.after);
  return today.add({ days: ahead + weeks * 7 });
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
    const monday = today.add({ days: 1 - today.dayOfWeek + offset * 7 });
    if (part === "workweekEnd" || part === "weekendEnd") {
      return monday.add({ days: part === "workweekEnd" ? 4 : 6 });
    }
    if (part === "weekend") {
      const days = (6 - today.dayOfWeek + 7) % 7;
      return today.add({ days: days || (offset ? 7 : 0) });
    }
    date = monday.add({ days: WEEK_OFFSETS[part] });
  } else if (unit === "quarter") {
    const months = ((3 - (today.month % 3)) % 3) + 3 * offset;
    return today.add({ months }).with({ day: 31 });
  } else if (unit === "month") {
    date = today.add({ months: offset }).with({ day: MONTH_DAYS[part] });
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
    case "monthDay":
      return calendarDate(spec, today);
    case "relative":
      return today.add({ days: spec.days });
    case "endOfDay":
      return today;
    case "weekday":
      return resolveWeekday(spec, today);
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
      return holidayDate(spec, today);
    case "monthRule":
      return monthRuleDate(spec, today);
    default:
      spec satisfies never;
      return null;
  }
}

/** A clock time, with am/pm inferred from the day part or the 1-7 pm rule. */
export function clockOf(
  time: TimeSpec,
  part: Phrase["part"]
): Temporal.PlainTime {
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
        : shared.add({ hours: 12 });
  } else if (
    end.meridiem === null &&
    Temporal.PlainTime.compare(endTime, startTime) <= 0 &&
    end.hour <= 12
  ) {
    // "9pm-1" ends at 1am, and "9pm-12" at midnight, not noon.
    endTime = endTime.add({ hours: 12 });
  }
  return { end: endTime, time: startTime };
}

function toRecurrence(
  repeat: RepeatSpec,
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
): TaskRecurrence | null {
  if (repeat.unsupported || repeat.monthRule || repeat.interval === 0) {
    return null;
  }
  const count =
    repeat.count ?? (repeat.span ? countIn(repeat, date, repeat.span) : null);
  let until = repeat.until && resolveDay(repeat.until, today);
  // "from monday until friday" typed on a Tuesday ends after that Monday.
  if (repeat.until && until && before(until, date)) {
    until = resolveDay(repeat.until, date);
  }
  const end: { count?: number; until?: string } = {};
  if (count !== null) {
    end.count = count;
  } else if (until) {
    end.until = until.toString();
  }
  const { freq, interval } = repeat;
  if (freq === "WEEKLY") {
    const days = repeat.byDay.length ? repeat.byDay : [date.dayOfWeek];
    const byDay = [...days]
      .sort((a, b) => a - b)
      .map((day) => codeAfterMonday(day - 1));
    return { ...end, byDay, freq, interval };
  }
  return freq === "MONTHLY"
    ? { ...end, byMonthDay: repeat.byMonthDay ?? date.day, freq, interval }
    : { ...end, freq, interval };
}

/** Occurrences before the exclusive span end, counted from the first one.
 * Daily, weekly and monthly spans are capped at ten years. */
function countIn(
  repeat: RepeatSpec,
  first: Temporal.PlainDate,
  span: { amount: number; unit: Unit }
) {
  const end = first.add({ [`${span.unit}s`]: Math.round(span.amount) });
  const { freq, interval } = repeat;
  if (!before(first, end)) {
    return 0;
  }
  if (freq === "YEARLY") {
    const years = end.year - first.year;
    const cycles = Math.floor(years / interval);
    return (
      cycles + Number(before(first.add({ years: cycles * interval }), end))
    );
  }
  const days = Math.min(first.until(end).days, 3660);
  if (freq === "DAILY") {
    return Math.ceil(days / interval);
  }
  if (freq === "WEEKLY") {
    const weekdays = repeat.byDay.length
      ? [...new Set(repeat.byDay)]
      : [first.dayOfWeek];
    const cycle = 7 * interval;
    let count = 0;
    for (const day of weekdays) {
      const offset = (day - first.dayOfWeek + cycle) % cycle;
      count += Math.ceil((days - offset) / cycle);
    }
    return count;
  }
  const last = first.add({ days: days - 1 });
  const months = (last.year - first.year) * 12 + last.month - first.month;
  const cycles = Math.floor(months / interval);
  const month = first.add({ months: cycles * interval });
  const candidate = month.with({ day: repeat.byMonthDay ?? first.day });
  return cycles + Number(!before(last, candidate));
}

/** The start and end times a phrase names, or its day part's hour. */
function timesOf({ allDay, end, noTime, part, time }: Phrase) {
  if (time && end) {
    return rangeOf(time, end, part);
  }
  if (time) {
    return { end: null, time: clockOf(time, part) };
  }
  if (part && !(noTime || allDay)) {
    return {
      end: null,
      time: Temporal.PlainTime.from({ hour: DAY_PARTS[part] }),
    };
  }
  return { end: null, time: null };
}

/**
 * Whether a deadline before the start means the next one: "monday, due friday",
 * typed on a Thursday. Not the day before, as in "tuesday 9am, confirm by
 * monday", unless that's today, nor "friday next week".
 */
export function isDueNext(
  day: DaySpec | undefined,
  due: Temporal.PlainDate,
  start: Temporal.PlainDate,
  today: Temporal.PlainDate
) {
  const early = due.until(start).days;
  if (day?.type === "weekday") {
    const fixed = day.weeks !== undefined || day.after;
    return !fixed && early > (due.equals(today) ? 0 : 1);
  }
  const endsPeriod =
    day?.type === "period" && day.unit !== "namedMonth" && day.offset === 0;
  return early > 0 && (endsPeriod || day?.type === "endOfDay");
}

/** Whether a phrase's time range ends past midnight ("10pm-1am"). */
export function crossesMidnight(phrase: Phrase) {
  if (!(phrase.time && phrase.end)) {
    return false;
  }
  const { end, time } = rangeOf(phrase.time, phrase.end, phrase.part);
  return Temporal.PlainTime.compare(end, time) <= 0;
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
    .round({ smallestUnit: "minute", roundingMode: "trunc" });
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
  const endAt = date.toPlainDateTime(end);
  return Temporal.PlainTime.compare(end, time) <= 0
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
  let start = phrase.start ? resolveDay(phrase.start, today) : null;
  // "Every tuesday starting jan 12", typed on the 14th, began this week. But
  // "starting aug 3", typed in January, is next summer's, and "from jan 5 until
  // jan 9", typed on the 14th, is next year's.
  if (repeat && phrase.start && "year" in phrase.start) {
    const until = repeat.until && resolveDay(repeat.until, today);
    if (!(start && until && before(start, until))) {
      start = resolveDay(phrase.start, today.subtract({ months: 3 }));
    }
  }
  const context: Context = { date, end, local, start, time, today };
  const when = repeat
    ? resolveRepeat(phrase, repeat, context, repeatCutoff)
    : resolveOnce(phrase, context);
  return when && finish({ ...when, allDay: phrase.allDay }, phrase, now);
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

/** The day of a one-off phrase: today or tomorrow when only a time is named. */
function onceDate(phrase: Phrase, context: Context) {
  const { local, time } = context;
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
    date.equals(context.today) &&
    Temporal.PlainTime.compare(time, local.toPlainTime()) < 0
  ) {
    date = date.add({ days: 1 });
  }
  return date;
}

/** A one-off phrase: its day and time, or its range of days. */
function resolveOnce(phrase: Phrase, context: Context): When | null {
  const { end, time } = context;
  const date = onceDate(phrase, context);
  if (!date) {
    return null;
  }
  const lastDay = phrase.lastDay && resolveDay(phrase.lastDay, date);
  if (lastDay && Temporal.PlainDate.compare(lastDay, date) > 0) {
    if (phrase.eachDay) {
      return {
        date,
        end: rangeEndAt(date, time, end),
        recurrence: { freq: "DAILY", interval: 1, until: lastDay.toString() },
        time,
      };
    }
    return {
      date,
      end: time && end ? lastDay.toPlainDateTime(end) : null,
      lastDay,
      recurrence: null,
      time,
    };
  }
  return { date, end: rangeEndAt(date, time, end), recurrence: null, time };
}

/**
 * First day from `earliest` on of a repeat counted from `from`. A named year
 * anchors an annual repeat.
 */
function firstOccurrence(
  { byDay, byMonthDay, freq, interval, monthRule }: RepeatSpec,
  from: Temporal.PlainDate,
  yearly: Temporal.PlainDate | null,
  earliest: Temporal.PlainDate
) {
  const since = before(from, earliest) ? earliest : from;
  if (monthRule) {
    return monthRuleDate(monthRule, since);
  }
  let first = from;
  if (yearly) {
    first =
      calendarDate(
        { type: "date", day: yearly.day, month: yearly.month, year: null },
        before(from, yearly) ? yearly : from
      ) ?? from;
  } else if (freq === "MONTHLY" && byMonthDay !== undefined) {
    first = from.with({ day: byMonthDay });
    if (before(first, from)) {
      first = from.add({ months: 1 }).with({ day: byMonthDay });
    }
  } else if (byDay.length) {
    // "Monthly on friday" starts on a friday, then keeps that date.
    const days = byDay.map((day) => (day - from.dayOfWeek + 7) % 7);
    first = from.add({ days: Math.min(...days) });
  }
  const step = interval || 1;
  // "Every other weekend": both its days are in the week it began in.
  const next = (byDay.length ? byDay : [first.dayOfWeek]).map((day) => {
    const began = first.add({ days: day - first.dayOfWeek });
    let date = began;
    // "P2W". Each from the first: after January 31 and February 28 comes
    // March 31.
    for (let n = step; before(date, since); n += step) {
      date = began.add(`P${n}${freq[0]}`);
    }
    return date;
  });
  const [soonest = first] = next.sort((a, b) =>
    Temporal.PlainDate.compare(a, b)
  );
  return soonest;
}

/**
 * A repeat with the day named beside it as its day ("monthly" and "the
 * 15th"). Null when that isn't a day this repeat can take.
 */
function repeatOnDay(
  repeat: RepeatSpec,
  day: DaySpec | undefined
): RepeatSpec | null {
  if (repeat.freq === "MONTHLY") {
    if (day?.type === "monthDay" && repeat.byMonthDay === undefined) {
      return { ...repeat, byMonthDay: day.day };
    }
    return day?.type === "monthRule" ? { ...repeat, monthRule: day } : null;
  }
  return repeat.freq === "WEEKLY" &&
    day?.type === "weekday" &&
    !repeat.byDay.length
    ? { ...repeat, byDay: [day.weekday] }
    : null;
}

function resolveRepeat(
  phrase: Phrase,
  repeat: RepeatSpec,
  context: Context,
  repeatCutoff?: Temporal.PlainTime | null
): When {
  const { date, end, local, start, time, today } = context;
  const onDay = repeatOnDay(repeat, phrase.day);
  const rule = onDay ?? { ...repeat };
  const cutoff = time ?? repeatCutoff;
  const earliest =
    cutoff && Temporal.PlainTime.compare(cutoff, local.toPlainTime()) < 0
      ? today.add({ days: 1 })
      : today;
  const yearly = rule.freq === "YEARLY" ? (date ?? start) : null;
  // A named day that isn't the repeat's is where it starts.
  const from = start ?? (onDay || yearly ? null : date) ?? earliest;
  if (rule.freq === "MONTHLY" && !rule.byDay.length) {
    rule.byMonthDay ??= from.day;
  }
  const named = phrase.start ?? phrase.day;
  // A day in the past stays when its year is typed.
  const stays = named && "year" in named && named.year;
  const first = firstOccurrence(rule, from, yearly, stays ? from : earliest);
  return {
    date: first,
    // "every 2 hours from 10 to 4" is a window, not each one's length.
    end: rule.unsupported ? null : rangeEndAt(first, time, end),
    recurrence: toRecurrence(rule, first, today),
    time,
  };
}

/** Converts a time given in another zone back to the user's. */
function finish(when: When, phrase: Phrase, now: Temporal.ZonedDateTime): When {
  const { zone } = phrase;
  if (!(zone && when.time)) {
    return when;
  }
  const move = (dateTime: Temporal.PlainDateTime) =>
    dateTime
      .toZonedDateTime(zone)
      .withTimeZone(now.timeZoneId)
      .toPlainDateTime();
  const start = move(when.date.toPlainDateTime(when.time));
  const days = when.date.until(start.toPlainDate()).days;
  let recurrence = when.recurrence;
  // "weekdays at 6:30pm ET" from Sydney is Tuesday to Saturday there.
  if (days !== 0 && recurrence?.freq === "WEEKLY") {
    const shifted = recurrence.byDay.map((code) =>
      codeAfterMonday(CODES.indexOf(code) + days)
    );
    recurrence = {
      ...recurrence,
      byDay: shifted.sort((a, b) => CODES.indexOf(a) - CODES.indexOf(b)),
    };
  }
  if (days !== 0 && recurrence?.freq === "MONTHLY") {
    recurrence = { ...recurrence, byMonthDay: start.day };
  }
  if (days !== 0 && recurrence?.until) {
    const until = Temporal.PlainDate.from(recurrence.until).add({ days });
    recurrence = { ...recurrence, until: until.toString() };
  }
  return {
    ...when,
    date: start.toPlainDate(),
    end: when.end && move(when.end),
    recurrence,
    time: start.toPlainTime(),
  };
}
