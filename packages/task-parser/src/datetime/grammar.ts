/**
 * Tokens → what a date phrase says: a day, a time of day, a range end, a
 * time zone and a repeat rule, each still relative to "now" (resolve.ts
 * turns them into dates).
 */
import { HOLIDAYS } from "./holidays";
import type { DayPart, Unit } from "./lexicon";
import {
  CITY_ZONES,
  lookup,
  MONTHS,
  NUMBER_WORDS,
  ORDINAL_WORDS,
  TIME_UNITS,
  UNIT_WORDS,
  WEEKDAYS,
  ZONES,
} from "./lexicon";
import type { Token } from "./tokens";

export type DaySpec =
  | { type: "date"; day: number; month: number; year: number | null }
  | { type: "relative"; days: number }
  | { type: "endOfDay" }
  /** "next" skips today; "after" adds a week ("friday after next"). */
  | {
      type: "weekday";
      weekday: number;
      next: boolean;
      after: boolean;
      /** That weekday in the calendar week this many weeks ahead ("tuesday next week"). */
      weeks?: number;
    }
  /** "the 15th": search ahead unless an explicit month offset was given. */
  | { type: "monthDay"; day: number; months: number | null }
  | { type: "month"; month: number; year: number | null; part: Part }
  | { type: "offset"; amount: number; unit: Unit | "businessDay" }
  | {
      type: "clockOffsetRange";
      first: number;
      last: number;
      unit: "hour" | "minute";
    }
  | {
      type: "week";
      weeks: number;
      part: Part | "weekend" | "weekendEnd" | "workweekEnd";
    }
  | { type: "period"; unit: "month" | "year"; offset: number; part: Part }
  | ({ type: "quarterEnd" } & ({ quarter: number } | { quarters: number }))
  /** `eve`: the day before ("christmas eve"). */
  | {
      type: "holiday";
      name: string;
      eve: boolean;
      year: number | null;
      weekday?: { day: number; direction: -1 | 1 };
    }
  | MonthRule;

export interface MonthRule {
  day: "calendar" | "business" | number;
  month: MonthRef;
  /** Days of the month or weekday occurrences, with -1 for last. */
  nths: number[];
  /** "of each month" */
  repeats: boolean;
  type: "monthRule";
}

export type Part = "start" | "mid" | "late" | "end" | "whole";
/** A month relative to now ("months" from this one) or by name. */
export type MonthRef =
  | { months: number }
  | { month: number; year: number | null };

export interface TimeSpec {
  hour: number;
  meridiem: "am" | "pm" | "24" | null;
  minute: number;
  /** Minutes before or after the named clock hour ("quarter to eight"). */
  minuteOffset?: number;
}

export interface RepeatSpec {
  byDay: number[];
  byMonthDay: number | null;
  count: number | null;
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  /** A month rule the task schema can't hold: only its first date is kept. */
  monthRule: MonthRule | null;
  /** "for 2 weeks": turned into a count once the rule is known. */
  span: { amount: number; unit: Unit } | null;
  /** Repeats more often than daily ("every 2 hours"): first date only. */
  unsupported: boolean;
  until: DaySpec | null;
}

export interface Phrase {
  businessShift: number;
  day: DaySpec | null;
  end: TimeSpec | null;
  /** "later this week", "after lunch" alone, "2 weeks after I finish". */
  needsDate: boolean;
  /** "eod": the day, explicitly with no time. */
  noTime: boolean;
  part: DayPart | null;
  repeat: RepeatSpec | null;
  /** Days added to `day` ("a week from friday", "the day before"). */
  shift: number;
  /** "starting next week": where a repeat (or the task) begins. */
  start: DaySpec | null;
  time: TimeSpec | null;
  /** "this afternoon": today even once it's over. */
  today: boolean;
  /** "labor day weekend": the Saturday of that day's weekend. */
  weekendOf: boolean;
  zone: string | null;
}

const WEEKDAY_INDEX = new Map<string, number>(
  WEEKDAYS.map((name, index) => [name, index + 1])
);
const PLURAL_WEEKDAYS = new Map<string, number>(
  WEEKDAYS.map((name, index) => [`${name}s`, index + 1])
);
const MONTH_INDEX = new Map<string, number>(
  MONTHS.map((name, index) => [name, index + 1])
);
/** The weekday (1 = Monday) or month (1 = January) a token names. */
const weekdayOf = (token: Token | undefined) =>
  WEEKDAY_INDEX.get(word(token) ?? "");
const monthOf = (token: Token | undefined) =>
  MONTH_INDEX.get(word(token) ?? "");
/** Minutes after an hour word ("nine forty five"). */
const MINUTE_WORDS: Record<string, number> = {
  fifteen: 15,
  "forty five": 45,
  forty: 40,
  fifty: 50,
  "fifty five": 55,
  thirty: 30,
  "twenty five": 25,
  twenty: 20,
  oclock: 0,
};
const DAY_PART_ALIASES: Record<string, DayPart> = {
  afternoon: "afternoon",
  afternoons: "afternoon",
  eve: "evening",
  evening: "evening",
  evenings: "evening",
  morning: "morning",
  mornings: "morning",
  night: "night",
  nights: "night",
  tonight: "night",
};
const FREQUENCY_WORDS: Record<string, [RepeatSpec["freq"], number]> = {
  annual: ["YEARLY", 1],
  bimonthly: ["MONTHLY", 2],
  biweekly: ["WEEKLY", 2],
  daily: ["DAILY", 1],
  fortnightly: ["WEEKLY", 2],
  monthly: ["MONTHLY", 1],
  nightly: ["DAILY", 1],
  quarterly: ["MONTHLY", 3],
  semiannually: ["MONTHLY", 6],
  weekly: ["WEEKLY", 1],
  yearly: ["YEARLY", 1],
};
const WORKDAYS = [1, 2, 3, 4, 5];
const QUARTER = /^q(?<quarter>[1-4])$/u;
/** "q2", "q3d", "q14d": a clinical-style repeat interval. */
const CLINICAL_REPEAT = /^q(?<interval>\d+)(?<unit>d|w|wk|m)?$/u;
/** "x10": a repeat count. */
const TIMES_SHORTHAND = /^x(?<count>\d+)$/u;
const RANGE_WORDS = new Set(["to", "until", "through", "-", "–", "and"]);
const START_WORDS = new Set([
  "starting",
  "start",
  "beginning",
  "begin",
  "begins",
  "from",
  "effective",
  "commencing",
]);
const UNTIL_WORDS = new Set(["until", "through", "ending", "ends"]);
const TIME_LEADS = new Set([
  "at",
  "@",
  "around",
  "about",
  "by",
  "before",
  "after",
  "from",
  "until",
  "to",
  "between",
  "and",
  "~",
  "approx",
  "approximately",
]);

/** Words after a bare hour that make it a clock time ("4 pm", "4ish"). */
const CLOCK_MARKS = new Set(["am", "pm", "oclock", "ish", "sharp"]);
const NAMED_HOURS: Record<string, number> = { midnight: 0, noon: 12 };

type Read<T> = { value: T; length: number } | null;

/** An ordinal: "3rd" or "third" (and "last" as -1 when allowed). */
function ordinalAt(token: Token | undefined, last = false): number | null {
  if (token?.kind === "number") {
    return token.ordinal ? token.value : null;
  }
  const text = word(token);
  if (text === null || (text === "last" && !last)) {
    return null;
  }
  return lookup(ORDINAL_WORDS, text) ?? null;
}

const word = (token: Token | undefined) =>
  token?.kind === "word" || token?.kind === "symbol" ? token.text : null;

const is = (token: Token | undefined, ...words: string[]) => {
  const text = word(token);
  return text !== null && words.includes(text);
};

/** A word to expect; a list allows any of its words. */
type Expected = string | string[];

function isExpected(token: Token | undefined, expected: Expected) {
  const text = word(token);
  return typeof expected === "string"
    ? text === expected
    : text !== null && expected.includes(text);
}

/** Whether the tokens from `i` read `words` in order. */
function wordsAt(tokens: Token[], i: number, ...words: Expected[]) {
  return words.every((expected, k) => isExpected(tokens[i + k], expected));
}

/** `i` moved past each of `words` that is there, in order ("end - of the"). */
function skipOptional(tokens: Token[], i: number, ...words: Expected[]) {
  let at = i;
  for (const expected of words) {
    if (isExpected(tokens[at], expected)) {
      at += 1;
    }
  }
  return at;
}

/** A number written as digits or words ("twenty one", "forty-five"). */
function numberAt(tokens: Token[], i: number): Read<number> {
  const token = tokens[i];
  if (token?.kind === "number" && !token.ordinal) {
    return { length: 1, value: token.value };
  }
  // "a", "a couple", "a few" are amounts (amountAt), not numbers.
  const value = lookup(NUMBER_WORDS, word(token));
  if (value === undefined || is(token, "a", "an", "couple", "few")) {
    return null;
  }
  // "twenty one", "forty-five"
  if (value >= 20 && value % 10 === 0) {
    const hyphen = is(tokens[i + 1], "-") ? 1 : 0;
    const unit = lookup(NUMBER_WORDS, word(tokens[i + 1 + hyphen]));
    if (unit !== undefined && unit >= 1 && unit <= 9) {
      return { length: 2 + hyphen, value: value + unit };
    }
  }
  return { length: 1, value };
}

/** An amount for an offset: a number, "a", "an", "a couple (of)", "a few", "half an". */
function amountAt(tokens: Token[], i: number): Read<number> {
  const fraction = fractionAt(tokens, i);
  if (fraction) {
    return fraction;
  }
  let at = i;
  if (wordsAt(tokens, at, ["a", "an"], ["couple", "few"])) {
    at += 1;
  }
  if (is(tokens[at], "couple", "few")) {
    const of = is(tokens[at + 1], "of") ? 1 : 0;
    return { length: at - i + 1 + of, value: is(tokens[at], "couple") ? 2 : 3 };
  }
  const number = is(tokens[at], "a", "an")
    ? { length: 1, value: 1 }
    : numberAt(tokens, at);
  if (!number) {
    return null;
  }
  const next = at + number.length;
  const mixed = is(tokens[next], "and") ? fractionAt(tokens, next + 1) : null;
  if (mixed) {
    return {
      length: next + 1 + mixed.length - i,
      value: number.value + mixed.value,
    };
  }
  return number;
}

/** A fraction written on its own ("half-an", "three quarters of an", "½"). */
function fractionAt(tokens: Token[], i: number): Read<number> {
  const first = tokens[i];
  if (first?.kind === "fraction") {
    const end = skipOptional(tokens, i + 1, "of", ["a", "an"]);
    return { length: end - i, value: first.value };
  }
  const article = is(first, "a", "an");
  const numerator = article ? null : numberAt(tokens, i);
  const at = skipOptional(
    tokens,
    i + (article ? 1 : (numerator?.length ?? 0)),
    "-"
  );
  const half = !numerator && is(tokens[at], "half");
  if (!(half || is(tokens[at], "quarter", "quarters"))) {
    return null;
  }
  const end = skipOptional(tokens, at + 1, "-", "of", ["a", "an"], "-");
  return { length: end - i, value: half ? 0.5 : (numerator?.value ?? 1) / 4 };
}

function unitAt(tokens: Token[], i: number): Unit | "fortnight" | null {
  if (is(tokens[i], "fortnight")) {
    return "fortnight";
  }
  return lookup(UNIT_WORDS, word(tokens[i])) ?? null;
}

const businessDaysAt = (tokens: Token[], i: number) =>
  wordsAt(tokens, i, ["business", "work", "working"], ["day", "days"]);

/** An elapsed offset without other date or clock text. */
export function isElapsedOffset(tokens: Token[]): boolean {
  const offset = readOffset(tokens, 0);
  return offset !== null && tokens.length === offset.length;
}

/** "in 2 weeks", "3 days from now", "in an hour and a half", "a fortnight". */
function readOffset(tokens: Token[], i: number): Read<DaySpec> {
  const lead = is(tokens[i], "in", "within", "after") ? 1 : 0;
  const amount = amountAt(tokens, i + lead);
  let at = i + lead + (amount?.length ?? 0);
  const range =
    lead && amount && readClockOffsetRange(tokens, at, amount.value);
  if (range) {
    return { ...range, length: at - i + range.length };
  }
  const unit = businessDaysAt(tokens, at) ? "businessDay" : unitAt(tokens, at);
  if (!(unit && (amount || lead))) {
    return null;
  }
  at += unit === "businessDay" ? 2 : 1;
  let value = amount?.value ?? 1;
  // "an hour and a half"
  const tail = is(tokens[at], "and") ? fractionAt(tokens, at + 1) : null;
  if (tail) {
    value += tail.value;
    at += 1 + tail.length;
  }
  if (wordsAt(tokens, at, ["from", "after"], ["now", "today"])) {
    at += 2;
  } else if (is(tokens[at], "later")) {
    at += 1;
  } else if (!lead) {
    return null;
  }
  const spec = toOffset(value, unit);
  return spec && { length: at - i, value: spec };
}

/** "in ten to fifteen minutes": both bounds share the unit. */
function readClockOffsetRange(
  tokens: Token[],
  i: number,
  first: number
): Read<DaySpec> {
  if (!is(tokens[i], "to", "-", "–")) {
    return null;
  }
  const upper = amountAt(tokens, i + 1);
  const unit = upper && unitAt(tokens, i + 1 + upper.length);
  if (!upper || (unit !== "hour" && unit !== "minute")) {
    return null;
  }
  return {
    length: upper.length + 2,
    value: { first, last: upper.value, type: "clockOffsetRange", unit },
  };
}

function toOffset(
  amount: number,
  unit: Unit | "fortnight" | "businessDay"
): DaySpec | null {
  if (unit === "fortnight") {
    return toOffset(amount * 14, "day");
  }
  if (Number.isInteger(amount)) {
    return { amount, type: "offset", unit };
  }
  switch (unit) {
    case "week":
      return toOffset(amount * 7, "day");
    case "day":
      return toOffset(amount * 24, "hour");
    case "hour":
    case "minute":
      return {
        amount: Math.round(amount * TIME_UNITS[unit].minutes),
        type: "offset",
        unit: "minute",
      };
    default:
      return null;
  }
}

/** A month name, with "of" before it allowed. */
function monthAt(tokens: Token[], i: number): Read<number> {
  const of = is(tokens[i], "of") ? 1 : 0;
  const month = monthOf(tokens[i + of]);
  return month ? { length: of + 1, value: month } : null;
}

function yearAt(tokens: Token[], i: number): Read<number> {
  const comma = is(tokens[i], ",", "-") ? 1 : 0;
  const token = tokens[i + comma];
  if (
    token?.kind === "number" &&
    !token.ordinal &&
    token.digits.length === 4 &&
    token.value >= 2000 &&
    token.value < 2100
  ) {
    return { length: comma + 1, value: token.value };
  }
  return null;
}

function dayNumberAt(tokens: Token[], i: number): Read<number> {
  const the = is(tokens[i], "the") ? 1 : 0;
  const token = tokens[i + the];
  if (token?.kind === "number" && token.value >= 1 && token.value <= 31) {
    // A bare number is a day only if it's short ("3", "03"), not "930".
    return token.digits.length <= 2
      ? { length: the + 1, value: token.value }
      : null;
  }
  // "november third"
  const ordinal = token?.kind === "word" ? ordinalAt(token) : null;
  if (ordinal !== null && ordinal >= 1) {
    return { length: the + 1, value: ordinal };
  }
  const oh = is(token, "oh", "o") ? 1 : 0;
  const cardinal = numberAt(tokens, i + the + oh);
  return cardinal && cardinal.value >= 1 && cardinal.value <= (oh ? 9 : 31)
    ? { length: the + oh + cardinal.length, value: cardinal.value }
    : null;
}

/** "nov 3", "november 3rd, 2026", "3 nov", "the 3rd of november". */
function readCalendarDate(tokens: Token[], i: number): Read<DaySpec> {
  const token = tokens[i];
  if (token?.kind === "date") {
    return {
      length: 1,
      value: {
        day: token.day,
        month: token.month,
        type: "date",
        year: token.year,
      },
    };
  }
  const month = monthOf(token);
  if (month) {
    const dot = is(tokens[i + 1], ".") ? 1 : 0;
    const day = dayNumberAt(tokens, i + 1 + dot);
    const end = i + 1 + dot + (day?.length ?? 0);
    // "may 5pm" is not May 5.
    if (!day || is(tokens[end], "am", "pm", "oclock", ":")) {
      return null;
    }
    return dateWithYear(tokens, i, end, day.value, month);
  }
  const day = dayNumberAt(tokens, i);
  if (!day) {
    return null;
  }
  // "28. October", "26-Oct-2026"
  const dot =
    is(tokens[i + day.length], ".", "-") && monthAt(tokens, i + day.length + 1)
      ? 1
      : 0;
  const named = monthAt(tokens, i + day.length + dot);
  if (!named) {
    return null;
  }
  const end = i + day.length + dot + named.length;
  return dateWithYear(tokens, i, end, day.value, named.value);
}

/** A date read from `i` up to `end`, with the year that may follow. */
function dateWithYear(
  tokens: Token[],
  i: number,
  end: number,
  day: number,
  month: number
): Read<DaySpec> {
  const year = yearAt(tokens, end);
  return {
    length: end - i + (year?.length ?? 0),
    value: { day, month, type: "date", year: year?.value ?? null },
  };
}

/** Words after an ordinal word that make it a day ("the first of", "third at 4"). */
const MONTH_DAY_FOLLOWERS = new Set([
  "of",
  "next",
  "at",
  "by",
  "on",
  "and",
  "am",
  "pm",
  "in",
  "this",
  "every",
  "each",
]);

/** "the 15th", "on the 3rd", "the 5th of next month", "15th". */
function readMonthDay(tokens: Token[], i: number): Read<DaySpec> {
  const the = is(tokens[i], "the") ? 1 : 0;
  const value = ordinalAt(tokens[i + the]);
  if (value === null || value < 1 || value > 31) {
    return null;
  }
  // "the first frost", "first thing": an ordinal word is a day only at the
  // end or before a date word.
  const follower = tokens[i + the + 1];
  if (
    tokens[i + the]?.kind === "word" &&
    follower?.kind === "word" &&
    !MONTH_DAY_FOLLOWERS.has(follower.text) &&
    !weekdayOf(follower) &&
    !monthOf(follower) &&
    !lookup(DAY_PART_ALIASES, follower.text)
  ) {
    return null;
  }
  let length = the + 1;
  const of = is(tokens[i + length], "of") ? 1 : 0;
  const month = i + length + of;
  let months: number | null = null;
  if (wordsAt(tokens, month, "next", "month")) {
    months = 1;
    length += of + 2;
  } else if (of && wordsAt(tokens, month, ["this", "the"], "month")) {
    months = is(tokens[month], "this") ? 0 : null;
    length += 3;
  }
  return { length, value: { day: value, months, type: "monthDay" } };
}

/** "friday", "this fri", "next tuesday", "the friday after next". */
function readWeekday(tokens: Token[], i: number): Read<DaySpec> {
  let at = is(tokens[i], "the") ? i + 1 : i;
  let next = false;
  let after = false;
  if (is(tokens[at], "next", "following", "coming")) {
    next = true;
    at += 1;
    if (wordsAt(tokens, at - 1, "next", "next")) {
      after = true;
      at += 1;
    }
  } else if (is(tokens[at], "this", "on", "upcoming")) {
    at += 1;
  }
  const weekday = weekdayOf(tokens[at]);
  if (!weekday) {
    return null;
  }
  at += 1;
  const week = skipOptional(tokens, at, "of", "the");
  if (wordsAt(tokens, week, "week", "after", "next")) {
    return {
      length: week + 3 - i,
      value: { after, next, type: "weekday", weekday, weeks: 2 },
    };
  }
  if (wordsAt(tokens, at, "after", "next")) {
    after = true;
    next = true;
    at += 2;
  } else if (is(tokens[at], "week")) {
    after = true;
    at += 1;
  } else if (
    is(tokens[at], "next") &&
    !lookup(UNIT_WORDS, word(tokens[at + 1]))
  ) {
    // "monday next"
    next = true;
    at += 1;
  } else if (wordsAt(tokens, at, ["next", "this"], "week")) {
    // "tuesday next week", "friday this week"
    const weeks = is(tokens[at], "next") ? 1 : 0;
    return {
      length: at - i + 2,
      value: { after, next, type: "weekday", weekday, weeks },
    };
  }
  return { length: at - i, value: { after, next, type: "weekday", weekday } };
}

const RELATIVE_DAYS: Record<string, number> = {
  now: 0,
  today: 0,
  tomorrow: 1,
  tonight: 0,
  yesterday: -1,
};

/** today, tonight, tomorrow, the day after tomorrow, yesterday. */
function readRelative(tokens: Token[], i: number): Read<DaySpec> {
  const the = is(tokens[i], "the") ? 1 : 0;
  if (wordsAt(tokens, i + the, "day", "after", "tomorrow")) {
    return { length: the + 3, value: { days: 2, type: "relative" } };
  }
  if (is(tokens[i + the], "overmorrow")) {
    return { length: the + 1, value: { days: 2, type: "relative" } };
  }
  const days = lookup(RELATIVE_DAYS, word(tokens[i]));
  return days === undefined
    ? null
    : { length: 1, value: { days, type: "relative" } };
}

const PART_WORDS: Record<string, Part> = {
  beginning: "start",
  early: "start",
  end: "end",
  late: "late",
  mid: "mid",
  middle: "mid",
  start: "start",
};

const WEEK_END: DaySpec = { part: "end", type: "week", weeks: 0 };
const MONTH_END: DaySpec = {
  offset: 0,
  part: "end",
  type: "period",
  unit: "month",
};
const QUARTER_END: DaySpec = { quarters: 0, type: "quarterEnd" };
const YEAR_END: DaySpec = {
  offset: 0,
  part: "end",
  type: "period",
  unit: "year",
};
const PERIOD_SHORTHANDS = {
  eom: MONTH_END,
  eoq: QUARTER_END,
  eow: WEEK_END,
  eoy: YEAR_END,
};
const PERIOD_ENDS = {
  month: MONTH_END,
  quarter: QUARTER_END,
  qtr: QUARTER_END,
  week: WEEK_END,
  year: YEAR_END,
};

/** "eom", "q3 end", "early next week", "end of the month", "this weekend". */
function readPeriod(tokens: Token[], i: number): Read<DaySpec> {
  const at = skipOptional(tokens, i, "the");
  const end = readPeriodEnd(tokens, i, at);
  return end ?? readPeriodPart(tokens, i, at);
}

function readPeriodEnd(tokens: Token[], i: number, at: number): Read<DaySpec> {
  const text = word(tokens[i]);
  if (text === "midmonth") {
    return { length: 1, value: { day: 15, months: null, type: "monthDay" } };
  }
  const shorthand = lookup(PERIOD_SHORTHANDS, text);
  if (shorthand) {
    return { length: 1, value: shorthand };
  }
  if (!is(tokens[at + 1], "end")) {
    return null;
  }
  const unit = word(tokens[at]);
  const end = lookup(PERIOD_ENDS, unit) ?? lookup(PERIOD_SHORTHANDS, unit);
  if (end) {
    return { length: at - i + 2, value: end };
  }
  return at === i ? quarterEnd(unit, 2) : null;
}

function quarterEnd(text: string | null, length: number): Read<DaySpec> {
  const quarter = QUARTER.exec(text ?? "");
  return quarter
    ? { length, value: { quarter: Number(quarter[1]), type: "quarterEnd" } }
    : null;
}

function readPeriodPart(
  tokens: Token[],
  i: number,
  lead: number
): Read<DaySpec> {
  let at = lead;
  const lastDay = wordsAt(tokens, at, "last", "day", "of");
  const part = lastDay
    ? "end"
    : (lookup(PART_WORDS, word(tokens[at])) ?? "whole");
  if (part !== "whole") {
    at = skipOptional(tokens, at + (lastDay ? 2 : 1), "-", "of", "the");
  }
  const quarter =
    part === "end" ? quarterEnd(word(tokens[at]), at - i + 1) : null;
  if (quarter) {
    return quarter;
  }
  const offset = is(tokens[at], "next", "following", "coming") ? 1 : 0;
  const named = offset === 1 || is(tokens[at], "this", "current");
  at += Number(named);
  const length = at - i + 1;
  const unit = word(tokens[at]);
  if (part === "whole" && !named && unit !== "weekend") {
    return null;
  }
  const period = relativePeriod(unit, part, offset, named);
  if (period) {
    return { length, value: period };
  }
  return part === "whole" ? null : namedMonth(tokens, i, at, part);
}

function relativePeriod(
  unit: string | null,
  part: Part,
  offset: number,
  named: boolean
): DaySpec | null {
  switch (unit) {
    case "weekend":
    case "weekends":
      return {
        part: part === "end" ? "weekendEnd" : "weekend",
        type: "week",
        weeks: offset,
      };
    case "week":
      return { part, type: "week", weeks: offset };
    case "workweek":
      if (part !== "end") {
        return null;
      }
      return named
        ? { part: "workweekEnd", type: "week", weeks: offset }
        : {
            after: false,
            next: false,
            type: "weekday",
            weekday: 5,
            weeks: offset,
          };
    case "quarter":
    case "qtr":
      return part === "end" ? { quarters: offset, type: "quarterEnd" } : null;
    case "month":
    case "year":
      return { offset, part, type: "period", unit };
    case "day":
      return part === "end" ? { days: 0, type: "relative" } : null;
    default:
      return null;
  }
}

/** A named month as a period: "november", "in november", "nov 2027". */
function readMonth(
  tokens: Token[],
  i: number,
  explicit = false
): Read<DaySpec> {
  const at = skipOptional(tokens, i, ["in", "this", "next"]);
  return namedMonth(tokens, i, at, "whole", explicit || at > i);
}

function namedMonth(
  tokens: Token[],
  i: number,
  at: number,
  part: Part,
  allowBareMay = false
): Read<DaySpec> {
  const month = monthOf(tokens[at]);
  if (!month) {
    return null;
  }
  const year = yearAt(tokens, at + 1);
  // "may" alone is too often the verb or a name.
  if (part === "whole" && month === 5 && !year && !allowBareMay) {
    return null;
  }
  return {
    length: at - i + 1 + (year?.length ?? 0),
    value: { month, part, type: "month", year: year?.value ?? null },
  };
}

/** "1st and 3rd", "last", "2nd & final": the ordinals of a month rule. */
function ordinalListAt(tokens: Token[], i: number): Read<number[]> {
  const nthAt = (token: Token | undefined) =>
    is(token, "final") ? -1 : ordinalAt(token, true);
  let at = i;
  const nths: number[] = [];
  while (true) {
    const nth = nthAt(tokens[at]);
    if (nth === null || nth > 31) {
      break;
    }
    nths.push(nth);
    at += 1;
    if (
      !(is(tokens[at], "and", "&", ",", "+") && nthAt(tokens[at + 1]) !== null)
    ) {
      break;
    }
    at += 1;
  }
  return nths.length > 0 ? { length: at - i, value: nths } : null;
}

const ORDINAL_DAYS: Record<string, MonthRule["day"]> = {
  day: "calendar",
  weekday: "business",
  weekend: 6,
};

function nthKindAt(tokens: Token[], i: number): Read<MonthRule["day"]> {
  if (wordsAt(tokens, i, ["business", "work", "working"], "day")) {
    return { length: 2, value: "business" };
  }
  const day = weekdayOf(tokens[i]) ?? lookup(ORDINAL_DAYS, word(tokens[i]));
  return day === undefined ? null : { length: 1, value: day };
}

/**
 * "of next month", "of october", "of each month": which month a rule is in.
 * `length` is 0 when no month is named.
 */
function nthMonthAt(
  tokens: Token[],
  i: number
): { length: number; month: MonthRef; repeats: boolean } {
  let month: MonthRef = { months: 0 };
  let repeats = false;
  if (!is(tokens[i], "of", "in")) {
    return { length: 0, month, repeats };
  }
  let after = i + 1;
  if (is(tokens[after], "next")) {
    month = { months: 1 };
    after += 1;
  } else if (is(tokens[after], "the", "this", "each", "every", "a")) {
    repeats = is(tokens[after], "each", "every");
    after += 1;
  }
  const byName = monthOf(tokens[after]);
  if (byName) {
    const year = yearAt(tokens, after + 1);
    return {
      length: after + 1 - i + (year?.length ?? 0),
      month: { month: byName, year: year?.value ?? null },
      repeats,
    };
  }
  if (is(tokens[after], "month")) {
    return { length: after + 1 - i, month, repeats };
  }
  return { length: 0, month, repeats };
}

/**
 * Days by position in a month: "the first monday of next month", "last
 * friday of the month", "the last day of october", "2nd and 4th wednesday",
 * "first business day of each month". `requireMonth`: only with "of …
 * month" (outside monthly repeats "the 1st" is a plain day).
 */
function readNthOfMonth(
  tokens: Token[],
  i: number,
  requireMonth = true
): Read<MonthRule> {
  let at = i;
  while (is(tokens[at], "the", "on", "every", "each")) {
    at += 1;
  }
  const ordinals = ordinalListAt(tokens, at);
  if (!ordinals) {
    return null;
  }
  const nths = ordinals.value;
  at += ordinals.length;
  const kind = nthKindAt(tokens, at);
  at += kind?.length ?? 0;
  const day = kind?.value ?? "calendar";
  // "first saturday each month", "1st sat ea mo"
  if (wordsAt(tokens, at, ["each", "every", "a"], "month")) {
    return {
      length: at + 2 - i,
      value: {
        day,
        month: { months: 0 },
        nths,
        repeats: true,
        type: "monthRule",
      },
    };
  }
  const { length, month, repeats } = nthMonthAt(tokens, at);
  // A single bare ordinal is a plain day ("the 15th"), read elsewhere.
  if (
    (requireMonth && length === 0) ||
    (!kind && (nths.length === 1 || nths.some((nth) => nth < 1)))
  ) {
    return null;
  }
  return {
    length: at + length - i,
    value: { day, month, nths, repeats, type: "monthRule" },
  };
}

/** Holidays by name; "christmas eve", "the day after thanksgiving". */
function readHoliday(
  tokens: Token[],
  i: number
): Read<Extract<DaySpec, { type: "holiday" }>> {
  const at = skipOptional(tokens, i, ["on", "the"]);
  const text = word(tokens[at]) ?? "";
  const entries = HOLIDAY_WORDS.get(text);
  if (!entries) {
    return null;
  }
  for (const { name, rest } of entries) {
    if (rest.every((expected, k) => isExpected(tokens[at + k + 1], expected))) {
      let length = at - i + rest.length + 1;
      if (name === "winter" && is(tokens[i + length], "break")) {
        return null;
      }
      if (is(tokens[i + length], "day")) {
        length += 1;
      }
      const eve = is(tokens[i + length], "eve");
      if (eve) {
        length += 1;
      }
      const year = yearAt(tokens, i + length);
      return {
        length: length + (year?.length ?? 0),
        value: { eve, name, type: "holiday", year: year?.value ?? null },
      };
    }
  }
  return null;
}

const HOLIDAY_WORDS = new Map<string, { name: string; rest: string[][] }[]>();
for (const name of Object.keys(HOLIDAYS)) {
  const [first = "", ...words] = name.split(" ");
  const rest = words.map((text) => [text, `${text}s`]);
  for (const key of [first, `${first}s`]) {
    const entries = HOLIDAY_WORDS.get(key) ?? [];
    entries.push({ name, rest });
    HOLIDAY_WORDS.set(key, entries);
  }
}
for (const entries of HOLIDAY_WORDS.values()) {
  entries.sort((a, b) => b.rest.length - a.rest.length);
}

/** "The Tuesday after Memorial Day": the closest matching weekday. */
function readHolidayWeekday(tokens: Token[], i: number): Read<DaySpec> {
  const at = is(tokens[i], "the") ? i + 1 : i;
  const weekday = weekdayOf(tokens[at]);
  if (!(weekday && is(tokens[at + 1], "before", "after"))) {
    return null;
  }
  const holiday = readHoliday(tokens, at + 2);
  if (!holiday) {
    return null;
  }
  return {
    length: at + 2 + holiday.length - i,
    value: {
      ...holiday.value,
      weekday: {
        day: weekday,
        direction: is(tokens[at + 1], "after") ? 1 : -1,
      },
    },
  };
}

/**
 * A clock time: "4pm", "16:30", "at 4", "noon", "half past 3", "quarter to
 * five", "nine forty five", "4 o'clock", "0800" after "at".
 */
function readTime(
  tokens: Token[],
  i: number,
  afterDay: boolean
): Read<TimeSpec> {
  const lead = TIME_LEADS.has(word(tokens[i]) ?? "") ? 1 : 0;
  const at = i + lead;
  const first = tokens[at];
  if (first?.kind === "time") {
    return withMeridiemWord(tokens, i, lead + 1, {
      hour: first.hour,
      meridiem: first.meridiem,
      minute: first.minute,
    });
  }
  const named = lookup(NAMED_HOURS, word(first));
  if (named !== undefined) {
    return {
      length: lead + 1,
      value: { hour: named, meridiem: "24", minute: 0 },
    };
  }
  const relative = relativeClock(tokens, at, is(tokens[i], "from", "between"));
  if (relative) {
    return { length: lead + relative.length, value: relative.value };
  }
  const number = clockNumberAt(tokens, at);
  if (!number) {
    return null;
  }
  if (number.military) {
    const military = militaryTime(number, lead > 0);
    return military && withMeridiemWord(tokens, i, lead + 1, military);
  }
  if (number.value > 24) {
    return null;
  }
  // "by 3 november", "bis zum 3. November": a day, not 3 o'clock.
  const dot = is(tokens[at + 1], ".") ? 1 : 0;
  if (monthOf(tokens[at + 1 + dot])) {
    return null;
  }
  // "nine forty five", "four thirty", "6 30"
  const minutes = minuteWordsAt(tokens, at + 1);
  const length = lead + 1 + (minutes?.length ?? 0);
  const spec: TimeSpec = {
    hour: number.value,
    meridiem: number.value > 12 ? "24" : null,
    minute: minutes?.value ?? 0,
  };
  const marked = CLOCK_MARKS.has(word(tokens[i + length]) ?? "");
  // A bare number is a time after a clock lead ("at 4"), a day ("tmrw 3"),
  // with minutes ("4 30"), with am/pm, at the start of a range ("2-3pm",
  // "9 to 11:30"), or before a day part ("4 in the afternoon").
  if (
    !(
      lead ||
      marked ||
      minutes ||
      afterDay ||
      isRangeAfter(tokens, i, length) ||
      isPartAfter(tokens, i + length) ||
      weekdayOf(tokens[skipOptional(tokens, i + length, "on")]) ||
      readZone(tokens, i + length)
    )
  ) {
    return null;
  }
  return withMeridiemWord(tokens, i, length, spec);
}

/** Military "0800", "1530" (and "2030" only after "at": 2030 is a year). */
function militaryTime(number: ClockNumber, lead: boolean): TimeSpec | null {
  const hour = Math.floor(number.value / 100);
  const minute = number.value % 100;
  if (
    hour <= 23 &&
    minute <= 59 &&
    (lead || number.digits.startsWith("0") || hour < 20)
  ) {
    const bare = number.digits.length === 3 && hour >= 1 && hour <= 12;
    return { hour, meridiem: bare ? null : "24", minute };
  }
  return null;
}

/** Whether the bare hour read from `i` (`length` tokens) starts a range ("2-3pm", "between 2 and 4"). */
function isRangeAfter(tokens: Token[], i: number, length: number) {
  const following = word(tokens[i + length]);
  return (
    RANGE_WORDS.has(following ?? "") &&
    (following !== "and" || i === 0 || is(tokens[i - 1], "between")) &&
    readTime(tokens, i + length + 1, true) !== null
  );
}

/** "quarter to 5", "half past 3", "10 past 4", "half nine", "twenty to six". */
function relativeClock(
  tokens: Token[],
  i: number,
  explicitRange: boolean
): Read<TimeSpec> {
  const amount = clockMinutesAt(tokens, i);
  if (!amount) {
    return null;
  }
  const { length, value: minutes } = amount;
  const separator = i + length;
  const start = clockNumberAt(tokens, i);
  const end = tokens[separator + 1];
  const endHour = clockNumberAt(tokens, separator + 1);
  // "five to six" is a relative clock. Digits before a later hour ("5 to
  // 6"), an explicit range cue or a following clock such as "6pm" make a
  // range, while "ten to eight pm" keeps its spoken reading.
  if (
    is(tokens[separator], "to") &&
    start &&
    start.value <= 24 &&
    (explicitRange ||
      (tokens[i]?.kind === "number" &&
        endHour !== null &&
        start.value < endHour.value) ||
      (start.value <= 12 && end?.kind === "time") ||
      (endHour &&
        start.value < endHour.value &&
        is(tokens[separator + 2], "am", "pm")) ||
      minutes % 5 !== 0)
  ) {
    return null;
  }
  const toward = is(tokens[i + length], "to", "before");
  const past = is(tokens[i + length], "past", "after");
  // British "half nine" is 9:30; other amounts need "past" or "to".
  if (!(toward || past) && minutes !== 30) {
    return null;
  }
  const hourAt = i + length + (toward || past ? 1 : 0);
  const token = tokens[hourAt];
  const named = lookup(NAMED_HOURS, word(token));
  let time: TimeSpec;
  if (token?.kind === "time") {
    time = token;
  } else if (named === undefined) {
    const hour = clockNumberAt(tokens, hourAt);
    if (!hour || hour.military || hour.value < 1 || hour.value > 12) {
      return null;
    }
    time = { hour: hour.value, meridiem: null, minute: 0 };
  } else {
    time = { hour: named, meridiem: "24", minute: 0 };
  }
  const { hour, meridiem, minute } = time;
  return withMeridiemWord(tokens, i, hourAt + 1 - i, {
    hour,
    meridiem,
    minute,
    minuteOffset: toward ? -minutes : minutes,
  });
}

/** The minutes before an hour: "half", "quarter", "a quarter", "10 past", "twenty to". */
function clockMinutesAt(tokens: Token[], i: number): Read<number> {
  if (is(tokens[i], "half")) {
    return { length: 1, value: 30 };
  }
  if (is(tokens[i], "quarter")) {
    return { length: 1, value: 15 };
  }
  if (wordsAt(tokens, i, "a", "quarter")) {
    return { length: 2, value: 15 };
  }
  const number = numberAt(tokens, i);
  if (
    number &&
    number.value < 60 &&
    is(tokens[i + number.length], "past", "to", "after", "before")
  ) {
    return number;
  }
  return null;
}

interface ClockNumber {
  digits: string;
  military: boolean;
  value: number;
}

/** An hour number: digits or words; 3-4 digits are military times. */
function clockNumberAt(tokens: Token[], i: number): ClockNumber | null {
  const token = tokens[i];
  if (token?.kind === "number" && !token.ordinal) {
    return {
      digits: token.digits,
      military: token.digits.length >= 3,
      value: token.value,
    };
  }
  const text = word(token);
  const value = lookup(NUMBER_WORDS, text);
  if (
    value === undefined ||
    value < 1 ||
    value > 24 ||
    text === "a" ||
    text === "an"
  ) {
    return null;
  }
  return { digits: String(value), military: false, value };
}

function minuteWordsAt(tokens: Token[], i: number): Read<number> {
  const token = tokens[i];
  // "6 30", "four 15"
  if (
    token?.kind === "number" &&
    !token.ordinal &&
    token.digits.length === 2 &&
    token.value < 60
  ) {
    return { length: 1, value: token.value };
  }
  if (is(token, "oh", "o")) {
    const digit = numberAt(tokens, i + 1);
    return digit && digit.value < 10
      ? { length: 1 + digit.length, value: digit.value }
      : null;
  }
  const text = word(token);
  if (text === null) {
    return null;
  }
  const hyphen = is(tokens[i + 1], "-") ? 1 : 0;
  const pair = lookup(
    MINUTE_WORDS,
    `${text} ${word(tokens[i + 1 + hyphen]) ?? ""}`
  );
  if (pair !== undefined) {
    return { length: 2 + hyphen, value: pair };
  }
  const value = lookup(MINUTE_WORDS, text);
  return value === undefined ? null : { length: 1, value };
}

function isPartAfter(tokens: Token[], i: number) {
  const at = wordsAt(tokens, i, "in", "the") ? i + 2 : i;
  return (
    lookup(DAY_PART_ALIASES, word(tokens[at])) !== undefined ||
    is(tokens[at], "tonight", "today", "tomorrow")
  );
}

/** Extends a time read from `i` with the "am"/"pm"/"oclock"/"ish"/"sharp" after it. */
function withMeridiemWord(
  tokens: Token[],
  i: number,
  length: number,
  spec: TimeSpec
): Read<TimeSpec> {
  let total = length;
  let value = spec;
  // "4:30 pm", "nine am", "1700 hours"
  while (true) {
    const text = word(tokens[i + total]) ?? "";
    if (
      !(CLOCK_MARKS.has(text) || (text === "hours" && value.meridiem === "24"))
    ) {
      return { length: total, value };
    }
    if ((text === "am" || text === "pm") && value.meridiem !== "24") {
      if (value.hour < 1 || value.hour > 12) {
        return null;
      }
      value = { ...value, meridiem: text };
    }
    total += 1;
  }
}

/** A time zone after a time: "PT", "EST", "london time", "NY time". */
function readZone(tokens: Token[], i: number): Read<string> {
  const at = is(tokens[i], "in") ? i + 1 : i;
  const zone = lookup(ZONES, word(tokens[at]));
  if (zone) {
    return {
      length: at - i + (is(tokens[at + 1], "time") ? 2 : 1),
      value: zone,
    };
  }
  for (const [name, value] of CITY_ZONE_NAMES) {
    const time = is(tokens[at + name.length], "time") ? 1 : 0;
    if ((time || at > i) && wordsAt(tokens, at, ...name)) {
      return { length: at - i + name.length + time, value };
    }
  }
  return null;
}

const CITY_ZONE_NAMES = Object.entries(CITY_ZONES).map(
  ([name, zone]) => [name.split(" "), zone] as const
);

function newRepeat(
  freq: RepeatSpec["freq"],
  fields: Partial<RepeatSpec> = {}
): RepeatSpec {
  return {
    byDay: [],
    byMonthDay: null,
    count: null,
    interval: 1,
    monthRule: null,
    span: null,
    unsupported: false,
    until: null,
    ...fields,
    freq,
  };
}

const repeatWeekday = (token: Token | undefined) =>
  weekdayOf(token) ?? PLURAL_WEEKDAYS.get(word(token) ?? "");

/** A list of weekdays: "mon, wed and fri", "tues + thurs", "mon-fri". */
function readWeekdayList(tokens: Token[], i: number): Read<number[]> {
  const days: number[] = [];
  let at = i;
  let last = i;
  while (at < tokens.length) {
    const day = repeatWeekday(tokens[at]);
    if (day) {
      // "mon-fri", "monday through friday": a span of days.
      const previous = days.at(-1);
      if (previous && is(tokens[at - 1], "-", "–", "through", "to")) {
        const distance = (day - previous + 7) % 7;
        for (let offset = 1; offset <= distance; offset += 1) {
          days.push(((previous - 1 + offset) % 7) + 1);
        }
      } else {
        days.push(day);
      }
      at += 1;
      last = at;
      continue;
    }
    if (
      days.length > 0 &&
      is(tokens[at], ",", "and", "&", "+", "/", "-", "–", "through", "to", "or")
    ) {
      at += 1;
      continue;
    }
    break;
  }
  return days.length > 0
    ? { length: last - i, value: [...new Set(days)] }
    : null;
}

const DAY_SETS: Record<string, number[]> = {
  mwf: [1, 3, 5],
  tr: [2, 4],
  tth: [2, 4],
  weekday: WORKDAYS,
  weekdays: WORKDAYS,
  weekends: [6, 7],
  weeknight: WORKDAYS,
  weeknights: WORKDAYS,
};
const DAY_LETTERS: Record<string, number> = {
  f: 5,
  m: 1,
  s: 6,
  sa: 6,
  su: 7,
  t: 2,
  th: 4,
  w: 3,
};

/** Shorthand day sets: "m/w/f", "mwf", "t/th", "tth", "m-f", "weekdays". */
function readDaySet(tokens: Token[], i: number): Read<number[]> {
  const set = lookup(DAY_SETS, word(tokens[i]));
  if (set) {
    return { length: 1, value: set };
  }
  if (
    wordsAt(
      tokens,
      i,
      ["school", "business", "work", "working"],
      ["days", "day", "nights"]
    )
  ) {
    return { length: 2, value: WORKDAYS };
  }
  // m/w/f, t/th, m-f
  const days: number[] = [];
  let at = i;
  while (true) {
    const day = lookup(DAY_LETTERS, word(tokens[at]));
    if (day === undefined) {
      break;
    }
    days.push(day);
    if (!is(tokens[at + 1], "/", "-")) {
      at += 1;
      break;
    }
    at += 2;
  }
  if (days.length < 2) {
    return null;
  }
  const mondayToFriday = days.length === 2 && days[0] === 1 && days[1] === 5;
  return { length: at - i, value: mondayToFriday ? WORKDAYS : days };
}

type RepeatRead = Read<{ repeat: RepeatSpec; time?: DayPart }>;

/** A repeat read over `length` tokens; `time` is a day part it implies ("nightly"). */
function repeatOf(
  length: number,
  freq: RepeatSpec["freq"],
  fields: Partial<RepeatSpec> = {},
  time?: DayPart
): RepeatRead {
  return { length, value: { repeat: newRepeat(freq, fields), time } };
}

const UNIT_FREQUENCIES: Partial<Record<Unit, RepeatSpec["freq"]>> = {
  day: "DAILY",
  month: "MONTHLY",
  week: "WEEKLY",
  year: "YEARLY",
};

/** The frequency a clinical-style unit letter means: "d", "w"/"wk", "m". */
const CLINICAL_FREQUENCIES: Record<string, RepeatSpec["freq"]> = {
  d: "DAILY",
  m: "MONTHLY",
  w: "WEEKLY",
};

/**
 * "every …", "each …", "daily", "biweekly", "mondays", "weekdays at 9",
 * "the 1st of every month", "q2 weeks".
 */
function readRepeat(
  tokens: Token[],
  i: number,
  repeating: boolean
): RepeatRead {
  return (
    readFrequencyWord(tokens, i) ??
    readClinicalRepeat(tokens, i) ??
    readOncePer(tokens, i) ??
    readEvery(tokens, i) ??
    readWeekdayRepeat(tokens, i, repeating) ??
    readMonthlyOrdinal(tokens, i)
  );
}

/** "daily", "biweekly", "nightly" (which also says when). */
function readFrequencyWord(tokens: Token[], i: number): RepeatRead {
  const text = word(tokens[i]);
  const frequency = lookup(FREQUENCY_WORDS, text);
  if (!frequency) {
    return null;
  }
  const [freq, interval] = frequency;
  const time = text === "nightly" ? "night" : undefined;
  return repeatOf(1, freq, { interval }, time);
}

/** q2 weeks, q3d, q14d */
function readClinicalRepeat(tokens: Token[], i: number): RepeatRead {
  const clinical = CLINICAL_REPEAT.exec(word(tokens[i]) ?? "");
  if (!clinical) {
    return null;
  }
  const unit = clinical[2] ?? word(tokens[i + 1]);
  const freq = lookup(CLINICAL_FREQUENCIES, unit?.[0]);
  if (!freq) {
    return null;
  }
  return repeatOf(clinical[2] ? 1 : 2, freq, {
    interval: Number(clinical[1]),
  });
}

/** "once a week", "once per month" */
function readOncePer(tokens: Token[], i: number): RepeatRead {
  if (!wordsAt(tokens, i, "once", ["a", "per", "every", "each"])) {
    return null;
  }
  const freq = lookup(
    UNIT_FREQUENCIES,
    lookup(UNIT_WORDS, word(tokens[i + 2]))
  );
  return freq ? repeatOf(3, freq) : null;
}

/** "mondays", "on weekdays", "three consecutive Fridays", "[R:12 hours]". */
function readWeekdayRepeat(
  tokens: Token[],
  i: number,
  repeating: boolean
): RepeatRead {
  const consecutive = readConsecutiveWeekdays(tokens, i);
  if (consecutive) {
    return consecutive;
  }
  const lead = is(tokens[i], "on") ? 1 : 0;
  const at = i + lead;
  const text = word(tokens[at]) ?? "";
  const plural = PLURAL_WEEKDAYS.has(text);
  const set = plural ? null : readDaySet(tokens, at);
  if (set) {
    const time =
      text === "weeknights" || text === "weeknight" ? "night" : undefined;
    return repeatOf(lead + set.length, "WEEKLY", { byDay: set.value }, time);
  }
  if (repeating && i === 0 && !plural) {
    const amount = readSpanInterval(tokens);
    if (amount) {
      return amount;
    }
  }
  const list = plural || repeating ? readWeekdayList(tokens, at) : null;
  return list && repeatOf(lead + list.length, "WEEKLY", { byDay: list.value });
}

function readConsecutiveWeekdays(tokens: Token[], i: number): RepeatRead {
  const count = numberAt(tokens, i);
  if (
    !count ||
    count.value <= 0 ||
    !is(tokens[i + count.length], "consecutive")
  ) {
    return null;
  }
  const weekday = repeatWeekday(tokens[i + count.length + 1]);
  return weekday === undefined
    ? null
    : repeatOf(count.length + 2, "WEEKLY", {
        byDay: [weekday],
        count: count.value,
      });
}

function readSpanInterval(tokens: Token[]): RepeatRead {
  const amount = amountAt(tokens, 0);
  if (!(amount && Number.isInteger(amount.value))) {
    return null;
  }
  const unit = lookup(UNIT_WORDS, word(tokens[amount.length]));
  if (!unit) {
    return null;
  }
  const freq = lookup(UNIT_FREQUENCIES, unit);
  return repeatOf(amount.length + 1, freq ?? "DAILY", {
    interval: amount.value,
    unsupported: freq === undefined,
  });
}

/** "the 1st of every month", "15th of each month" */
function readMonthlyOrdinal(tokens: Token[], i: number): RepeatRead {
  const lead = is(tokens[i], "the", "on") ? 1 : 0;
  const ordinal = ordinalAt(tokens[i + lead]);
  if (ordinal === null || ordinal <= 0) {
    return null;
  }
  const at = skipOptional(tokens, i + lead + 1, "of");
  if (!wordsAt(tokens, at, ["every", "each"], "month")) {
    return null;
  }
  return repeatOf(at + 2 - i, "MONTHLY", { byMonthDay: ordinal });
}

/** "every other", "every 2nd week", "every 3": the interval and how many tokens say it. */
function everyIntervalAt(
  tokens: Token[],
  at: number
): { interval: number; length: number } {
  if (is(tokens[at], "other")) {
    return { interval: 2, length: 1 };
  }
  const ordinal = ordinalAt(tokens[at]);
  if (
    ordinal !== null &&
    ordinal > 0 &&
    (lookup(UNIT_WORDS, word(tokens[at + 1])) ||
      is(tokens[at + 1], "quarter", "quarters") ||
      (ordinal === 2 && weekdayOf(tokens[at + 1]))) &&
    !is(tokens[at + 2], "of")
  ) {
    return { interval: ordinal, length: 1 };
  }
  const amount = numberAt(tokens, at) ?? amountAt(tokens, at);
  if (amount && Number.isInteger(amount.value) && !is(tokens[at], "a", "an")) {
    return { interval: amount.value, length: amount.length };
  }
  return { interval: 1, length: 0 };
}

/** "every"/"each"/"all", then the interval and what repeats. */
function readEvery(tokens: Token[], i: number): RepeatRead {
  if (!is(tokens[i], "every", "each", "all")) {
    return null;
  }
  const at = is(tokens[i + 1], "single") ? i + 2 : i + 1;
  if (readCalendarDate(tokens, at)) {
    return repeatOf(at - i, "YEARLY");
  }
  const amount = amountAt(tokens, at);
  if (amount) {
    const unit = unitAt(tokens, at + amount.length);
    if (unit === "hour" || unit === "minute") {
      return repeatOf(at + amount.length + 1 - i, "DAILY", {
        unsupported: true,
      });
    }
  }
  const { interval, length } = everyIntervalAt(tokens, at);
  return readEveryUnit(tokens, i, at + length, interval);
}

/** What repeats after "every [interval]": a unit, day part, day set or date. */
function readEveryUnit(
  tokens: Token[],
  i: number,
  at: number,
  interval: number
): RepeatRead {
  // "every 3rd Thursday", "every last Friday of the month", "every 15th".
  const day = at === i + 1 ? ordinalAt(tokens[at], true) : null;
  const nth = readNthOfMonth(tokens, at, day === null);
  if (nth) {
    return repeatOf(at - i + nth.length, "MONTHLY", { monthRule: nth.value });
  }
  const length = at - i + 1;
  if (day !== null && day > 0) {
    return repeatOf(length, "MONTHLY", { byMonthDay: day });
  }
  const text = word(tokens[at]) ?? "";
  const unit = lookup(UNIT_WORDS, text);
  if (unit === "hour" || unit === "minute") {
    return repeatOf(length, "DAILY", { unsupported: true });
  }
  const freq = lookup(UNIT_FREQUENCIES, unit);
  if (freq) {
    return repeatOf(length, freq, { interval });
  }
  if (text === "fortnight") {
    return repeatOf(length, "WEEKLY", { interval: 2 * interval });
  }
  if (text === "quarter" || text === "quarters") {
    return repeatOf(length, "MONTHLY", { interval: 3 * interval });
  }
  // "every morning", "every night", "every weekday morning"
  const part = lookup(DAY_PART_ALIASES, text);
  if (part) {
    return repeatOf(length, "DAILY", { interval }, part);
  }
  const set =
    text === "weekend"
      ? { length: 1, value: [6, 7] }
      : (readDaySet(tokens, at) ?? readWeekdayList(tokens, at));
  if (set) {
    const after = at + set.length;
    const on = is(tokens[after], "on")
      ? readWeekdayList(tokens, after + 1)
      : null;
    if (on?.value.every((weekday) => set.value.includes(weekday))) {
      return weekdayRepeat(i, after + 1, on, interval);
    }
    return weekdayRepeat(i, at, set, interval);
  }
  // Leave the calendar date for the day reader so it anchors the repeat.
  return (
    readCalendarDate(tokens, at) && repeatOf(at - i, "YEARLY", { interval })
  );
}

function weekdayRepeat(
  i: number,
  at: number,
  days: NonNullable<Read<number[]>>,
  interval: number
) {
  return repeatOf(at + days.length - i, "WEEKLY", {
    byDay: days.value,
    interval,
  });
}

export function parsePhrase(tokens: Token[], repeating = false): Phrase {
  const phrase: Phrase = {
    businessShift: 0,
    day: null,
    end: null,
    noTime: false,
    part: null,
    today: false,
    weekendOf: false,
    needsDate: false,
    repeat: null,
    shift: 0,
    start: null,
    time: null,
    zone: null,
  };
  let marker: Marker = null;
  let i = 0;
  while (i < tokens.length) {
    const prefix = readPrefix(tokens, phrase, i, marker, repeating);
    if (prefix) {
      i += prefix.length;
      marker = prefix.value;
      continue;
    }
    const length =
      readRepeatLength(tokens, phrase, i) ||
      readRepeatRule(tokens, phrase, i, marker, repeating) ||
      readDayShift(tokens, phrase, i) ||
      readAfterTime(tokens, phrase, i);
    if (length) {
      i += length;
      marker = null;
      continue;
    }

    const clock = readClock(tokens, phrase, i, marker);
    const consumed =
      clock ||
      readDayStep(tokens, phrase, i, marker) ||
      readDayPart(tokens, phrase, i) ||
      readDayWord(tokens, phrase, i) ||
      readLoneNumber(tokens, phrase, i);
    if (consumed) {
      marker =
        clock && !phrase.end && is(tokens[i], "from", "between")
          ? "range"
          : null;
      i += consumed;
      continue;
    }
    marker = unreadMarker(tokens[i], marker);
    i += 1;
  }
  return phrase;
}

type Marker = "start" | "until" | "through" | "range" | null;

function readPrefix(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker,
  repeating: boolean
): Read<Marker> {
  const idiom =
    readCompletionGap(tokens, phrase, i) ||
    readWeekAfterNext(tokens, phrase, i, marker) ||
    readLaterThis(tokens, phrase, i) ||
    readMeal(tokens, phrase, i);
  return idiom
    ? { length: idiom, value: null }
    : readMarker(tokens, phrase, i, repeating);
}

/** Date markers reach past words ("until my exam on december 8"). */
function unreadMarker(token: Token | undefined, marker: Marker): Marker {
  const text = word(token) ?? "";
  return text === "before" ||
    text === "after" ||
    (marker === "range" && token?.kind !== "symbol" && !FILLER_WORDS.has(text))
    ? null
    : marker;
}

/** What can come after "7 days after": completion, not a date. */
const COMPLETION_WORDS = [
  "i",
  "completion",
  "completing",
  "finishing",
  "done",
  "it",
  "each",
  "every",
  "last",
  "the",
  "my",
];
const MEAL_WORDS = [
  "lunch",
  "dinner",
  "breakfast",
  "work",
  "school",
  "bed",
  "class",
];
/** Words that join date expressions without saying anything themselves. */
const FILLER_WORDS = new Set([
  "this",
  "on",
  "at",
  "the",
  "in",
  "of",
  "by",
  "due",
  "around",
  "about",
  "and",
  "next",
  "every",
]);

/**
 * "7 days after i finish", "3 wks after I mark it done": counted from
 * completion, which the schema can't hold.
 */
function readCompletionGap(tokens: Token[], phrase: Phrase, i: number) {
  const gap = amountAt(tokens, i);
  if (
    !(
      gap &&
      lookup(UNIT_WORDS, word(tokens[i + gap.length])) &&
      wordsAt(tokens, i + gap.length + 1, ["after", "from"], COMPLETION_WORDS)
    )
  ) {
    return null;
  }
  phrase.needsDate = true;
  let end = i;
  while (end < tokens.length && !START_WORDS.has(word(tokens[end]) ?? "")) {
    end += 1;
  }
  return end - i;
}

/** "the week after next": two weeks out. */
function readWeekAfterNext(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker
) {
  const the = is(tokens[i], "the") ? 1 : 0;
  if (!wordsAt(tokens, i + the, "week", "after", "next")) {
    return null;
  }
  placeDay(phrase, { amount: 14, type: "offset", unit: "day" }, marker);
  return the + 3;
}

/** "later this week": no day to put it on (a repeat runs until then). */
function readLaterThis(tokens: Token[], phrase: Phrase, i: number) {
  if (!wordsAt(tokens, i, "later", "this", ["week", "month"])) {
    return null;
  }
  if (phrase.repeat) {
    phrase.repeat.until ??= is(tokens[i + 2], "week") ? WEEK_END : MONTH_END;
  } else {
    phrase.needsDate = true;
  }
  return 3;
}

/** "after lunch" is 13:00; "before lunch", "after dinner" say no time. */
function readMeal(tokens: Token[], phrase: Phrase, i: number) {
  if (!wordsAt(tokens, i, ["after", "before"], MEAL_WORDS)) {
    return null;
  }
  const lunch = is(tokens[i + 1], "lunch");
  if (lunch && is(tokens[i], "after")) {
    phrase.time ??= { hour: 13, meridiem: "24", minute: 0 };
    // Alone, it says when in a day, not which day.
    phrase.needsDate =
      phrase.needsDate ||
      (phrase.day === null && i === 0 && tokens.length === 2);
  } else if (lunch) {
    phrase.noTime = true;
  }
  return 2;
}

/** "starting", "until", "up to": where the next day goes. */
function readMarker(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  repeating: boolean
): Read<Marker> {
  const text = word(tokens[i]) ?? "";
  if (
    START_WORDS.has(text) &&
    !(
      text === "from" &&
      phrase.time === null &&
      readTime(tokens, i + 1, true) !== null
    )
  ) {
    return { length: 1, value: "start" };
  }
  if (UNTIL_WORDS.has(text) && (phrase.repeat || repeating)) {
    const up = is(tokens[i + 1], "on", "to") ? 1 : 0;
    return { length: 1 + up, value: text === "through" ? "through" : "until" };
  }
  if (wordsAt(tokens, i, "up", ["to", "until"]) && phrase.repeat) {
    return { length: 2, value: "until" };
  }
  return null;
}

/** How long a repeat runs: "for 2 weeks", "for 6 sessions", "10 times", "x10". */
function readRepeatLength(tokens: Token[], phrase: Phrase, i: number) {
  if (!phrase.repeat) {
    return null;
  }
  let lead = is(tokens[i], "for", "x") ? 1 : 0;
  if (wordsAt(tokens, i, ["stop", "end"], "after")) {
    lead = 2;
  }
  const span = lead ? readSpan(tokens, i + lead) : null;
  if (span) {
    const { amount, unit } = span.value;
    if (unit === "times") {
      phrase.repeat.count = amount;
    } else {
      phrase.repeat.span = { amount, unit };
    }
    return lead + span.length;
  }
  const times = readTimes(tokens, i);
  if (times) {
    phrase.repeat.count = times.value;
    return times.length;
  }
  return null;
}

/** A repeat rule, or (in a monthly repeat) "on the last day", "2nd and 4th wed". */
function readRepeatRule(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker,
  repeating: boolean
) {
  if (marker === "until" || marker === "through") {
    return null;
  }
  const repeat = readRepeat(tokens, i, repeating);
  if (repeat) {
    mergeRepeat(phrase, repeat.value.repeat);
    if (repeat.value.time && !phrase.part) {
      phrase.part = repeat.value.time;
    }
    return repeat.length;
  }
  if (phrase.repeat?.freq === "MONTHLY" && !phrase.repeat.monthRule) {
    const rule = readNthOfMonth(tokens, i, false);
    if (rule) {
      phrase.repeat.monthRule = rule.value;
      return rule.length;
    }
  }
  return null;
}

/** "a week from tuesday", "3 days after christmas", "the day before" */
function readDayShift(tokens: Token[], phrase: Phrase, i: number) {
  const shift = readShift(tokens, i);
  if (!shift) {
    return null;
  }
  phrase.shift += shift.value.days;
  phrase.businessShift += shift.value.businessDays;
  return shift.length;
}

/** After a time: its zone ("3pm ET") or a range end ("2-4pm", "10 till noon"). */
function readAfterTime(tokens: Token[], phrase: Phrase, i: number) {
  if (!phrase.time) {
    return null;
  }
  const zone = readZone(tokens, i);
  if (zone) {
    phrase.zone = zone.value;
    return zone.length;
  }
  const text = word(tokens[i]) ?? "";
  if (phrase.end || !RANGE_WORDS.has(text)) {
    return null;
  }
  const end = readTime(tokens, i + 1, true);
  if (!end) {
    return null;
  }
  phrase.end = end.value;
  return 1 + end.length;
}

function readClock(tokens: Token[], phrase: Phrase, i: number, marker: Marker) {
  if (is(tokens[i], "after") && readOffset(tokens, i)) {
    return null;
  }
  const time = readTime(tokens, i, phrase.day !== null || marker === "start");
  if (!time) {
    return null;
  }
  if (!phrase.time) {
    phrase.time = time.value;
  } else if (!phrase.end && marker === "range") {
    phrase.end = time.value;
  }
  return time.length;
}

/** A day, placed by the marker before it. */
function readDayStep(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker
) {
  const day =
    readDay(tokens, i) ??
    (marker === "through" ? readMonth(tokens, i, true) : null);
  if (!day) {
    return null;
  }
  if (
    day.value.type === "monthRule" &&
    day.value.repeats &&
    marker !== "until" &&
    marker !== "through" &&
    marker !== "start"
  ) {
    // "the first tuesday of each month": a monthly rule the schema can't hold.
    mergeRepeat(phrase, newRepeat("MONTHLY", { monthRule: day.value }));
    return day.length;
  }
  placeDay(phrase, day.value, marker);
  // "labor day weekend", "july 4th weekend"
  if (is(tokens[i + day.length], "weekend") && day.value.type !== "week") {
    phrase.weekendOf = true;
    return day.length + 1;
  }
  if (word(tokens[i + day.length - 1]) === "tonight") {
    phrase.part ??= "night";
  }
  return day.length;
}

/** Day parts: "morning", "in the evening", "tonight" (also a day). */
function readDayPart(tokens: Token[], phrase: Phrase, i: number) {
  const part = readPart(tokens, i);
  if (!part) {
    return null;
  }
  phrase.part = part.value;
  if (is(tokens[i], "this")) {
    phrase.today = true;
  }
  return part.length;
}

/** "eod", "first thing", "lunch", "dinner". */
function readDayWord(tokens: Token[], phrase: Phrase, i: number) {
  const text = word(tokens[i]);
  if (text === "eod" || text === "eob") {
    phrase.day ??= { type: "endOfDay" };
    phrase.noTime = true;
    return 1;
  }
  if (wordsAt(tokens, i, "first", "thing")) {
    phrase.part = "morning";
    return 2;
  }
  if (text === "lunch") {
    phrase.time ??= { hour: 12, meridiem: "24", minute: 0 };
    return 1;
  }
  if (text === "dinner" || text === "breakfast") {
    return 1;
  }
  return null;
}

/** A bare day or hour left in a schedule span. */
function readLoneNumber(tokens: Token[], phrase: Phrase, i: number) {
  if (tokens.length > 2) {
    return null;
  }
  const lone = tokens[i];
  if (
    lone?.kind === "number" &&
    !lone.ordinal &&
    lone.value >= 13 &&
    lone.value <= 31 &&
    lone.digits.length === 2
  ) {
    phrase.day = { day: lone.value, months: null, type: "monthDay" };
    return 1;
  }
  // A lone hour: "[U:five]", "[S:6]".
  if (phrase.time) {
    return null;
  }
  const hour = clockNumberAt(tokens, i);
  if (hour && !hour.military && hour.value >= 1 && hour.value <= 12) {
    phrase.time = { hour: hour.value, meridiem: null, minute: 0 };
    return 1;
  }
  return null;
}

/** "for 2 weeks", "for the next 4 weeks", "for 10 days", "for 6 sessions". */
function readSpan(
  tokens: Token[],
  i: number
): Read<{ amount: number; unit: Unit | "times" }> {
  let at = skipOptional(tokens, i, "the", "next");
  const amount = amountAt(tokens, at);
  if (!amount) {
    return null;
  }
  at += amount.length;
  const length = at - i + 1;
  if (
    is(
      tokens[at],
      "times",
      "sessions",
      "occurrences",
      "rounds",
      "classes",
      "lessons",
      "calls"
    )
  ) {
    return { length, value: { amount: amount.value, unit: "times" } };
  }
  const unit = unitAt(tokens, at);
  if (unit === "fortnight") {
    return { length, value: { amount: amount.value * 2, unit: "week" } };
  }
  if (unit && unit !== "hour" && unit !== "minute") {
    return { length, value: { amount: amount.value, unit } };
  }
  return null;
}

function readTimes(tokens: Token[], i: number): Read<number> {
  const amount = numberAt(tokens, i);
  if (
    amount &&
    is(tokens[i + amount.length], "times", "sessions", "occurrences")
  ) {
    return { length: amount.length + 1, value: amount.value };
  }
  const text = word(tokens[i]) ?? "";
  const match = TIMES_SHORTHAND.exec(text);
  return match ? { length: 1, value: Number(match[1]) } : null;
}

const SHIFT_DAYS: Partial<Record<Unit, number>> = { day: 1, week: 7 };

/** "a week from", "2 days after", "3 days before", "the day after". */
function readShift(
  tokens: Token[],
  i: number
): Read<{ businessDays: number; days: number }> {
  let at = is(tokens[i], "the") ? i + 1 : i;
  const amount = amountAt(tokens, at);
  const count = amount?.value ?? (is(tokens[at], "day", "week") ? 1 : null);
  if (count === null) {
    return null;
  }
  at += amount?.length ?? 0;
  const business = businessDaysAt(tokens, at);
  const days = business
    ? 1
    : lookup(SHIFT_DAYS, lookup(UNIT_WORDS, word(tokens[at])));
  if (days === undefined || !Number.isInteger(count)) {
    return null;
  }
  at += business ? 2 : 1;
  if (
    !is(tokens[at], "from", "after", "before") ||
    // "from now" is an offset; "the day after tomorrow" a relative day.
    wordsAt(tokens, at, "from", ["now", "today"]) ||
    (!amount && wordsAt(tokens, at, "after", "tomorrow"))
  ) {
    return null;
  }
  const sign = is(tokens[at], "before") ? -1 : 1;
  const shift = sign * count * days;
  return {
    length: at - i + 1,
    value: { businessDays: business ? shift : 0, days: business ? 0 : shift },
  };
}

function readPart(tokens: Token[], i: number): Read<DayPart> {
  const at = skipOptional(tokens, i, ["in", "at", "this", "during"], "the", [
    "early",
    "late",
  ]);
  const part = lookup(DAY_PART_ALIASES, word(tokens[at]));
  if (part) {
    return { length: at - i + 1, value: part };
  }
  // "sat am", "tomorrow pm"
  if (is(tokens[at], "am") && at === i) {
    return { length: 1, value: "morning" };
  }
  if (is(tokens[at], "pm") && at === i) {
    return { length: 1, value: "afternoon" };
  }
  return null;
}

function readDay(tokens: Token[], i: number): Read<DaySpec> {
  return (
    readHoliday(tokens, i) ??
    readHolidayWeekday(tokens, i) ??
    readNthOfMonth(tokens, i) ??
    readCalendarDate(tokens, i) ??
    readOffset(tokens, i) ??
    readRelative(tokens, i) ??
    readWeekdayWithDate(tokens, i) ??
    readWeekday(tokens, i) ??
    readPeriod(tokens, i) ??
    readMonthDay(tokens, i) ??
    readMonth(tokens, i)
  );
}

/** "wed 28 oct", "wednesday the 28th", "fri 10/30": the date wins. */
function readWeekdayWithDate(tokens: Token[], i: number): Read<DaySpec> {
  const weekday = weekdayOf(tokens[i]);
  if (!weekday) {
    return null;
  }
  const comma = is(tokens[i + 1], ",") ? 1 : 0;
  const date =
    readCalendarDate(tokens, i + 1 + comma) ??
    readMonthDay(tokens, i + 1 + comma);
  return date ? { length: 1 + comma + date.length, value: date.value } : null;
}

function placeDay(phrase: Phrase, day: DaySpec, marker: Marker) {
  if (marker === "until" || marker === "through") {
    if (phrase.repeat) {
      phrase.repeat.until ??=
        marker === "through" && day.type === "month" && day.part === "whole"
          ? { ...day, part: "end" }
          : day;
    }
    return;
  }
  if (marker === "start" && (phrase.repeat || phrase.day)) {
    phrase.start ??= day;
    return;
  }
  // "every evening this week": a repeat until the week is out.
  if (phrase.repeat && day.type === "week" && day.part === "whole") {
    phrase.repeat.until ??= { part: "end", type: "week", weeks: day.weeks };
    return;
  }
  if (!phrase.day || phrase.day.type === "endOfDay") {
    phrase.day = day;
    return;
  }
  // "next week tuesday": that weekday in that week.
  if (
    phrase.day.type === "week" &&
    phrase.day.part === "whole" &&
    day.type === "weekday"
  ) {
    phrase.day = { ...day, weeks: phrase.day.weeks };
    return;
  }
  // A weekday followed by a more exact date ("monday, nov 9").
  if (
    phrase.day.type === "weekday" &&
    (day.type === "date" || day.type === "monthDay")
  ) {
    phrase.day = day;
  }
}

function mergeRepeat(phrase: Phrase, repeat: RepeatSpec) {
  const current = phrase.repeat;
  if (!current) {
    phrase.repeat = repeat;
    return;
  }
  // "every week on mon and thu", "monthly on the 15th"
  if (repeat.byDay.length > 0) {
    current.byDay = [...new Set([...current.byDay, ...repeat.byDay])];
    if (current.freq === "DAILY") {
      current.freq = "WEEKLY";
    }
  }
  current.byMonthDay ??= repeat.byMonthDay;
  current.count ??= repeat.count;
  current.monthRule ??= repeat.monthRule;
}
