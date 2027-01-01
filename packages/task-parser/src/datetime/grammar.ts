/**
 * Tokens → what a date phrase says: a day, a time of day, a range end, a
 * time zone and a repeat rule, each still relative to "now" (resolve.ts
 * turns them into dates).
 */
import type { Holiday } from "./holidays";
import { HOLIDAYS } from "./holidays";
import type { DayPart, Unit } from "./lexicon";
import {
  CLOCK_CUES,
  FRACTION_WORDS,
  lookup,
  MONTHS,
  NUMBER_WORDS,
  OFFSET_LEADS,
  OFFSET_TAIL,
  ORDINAL_WORDS,
  TIME_UNITS,
  UNIT_WORDS,
  WEEKDAYS,
  ZONES,
} from "./lexicon";
import { crossesMidnight } from "./resolve";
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
  | Offset
  | Period
  | Holiday
  | MonthRule;

type Offset = { type: "offset"; amount: number } & (
  | { unit: "hour" | "minute"; upper?: number }
  | { unit: "day" | "week" | "month" | "year" | "businessDay" }
);

export interface MonthRule {
  day: "calendar" | "business" | number;
  month: MonthRef;
  /** Days of the month or weekday occurrences, with -1 for last. */
  nths: number[];
  /** "of each month" */
  repeats: boolean;
  type: "monthRule";
}

type Part = "start" | "mid" | "late" | "end" | "whole";
type WeekPart = Part | "weekend" | "weekendEnd" | "workweekEnd";
type Period = { type: "period" } & (
  | { unit: "week"; offset: number; part: WeekPart }
  | { unit: "month" | "year" | "quarter"; offset: number; part: Part }
  | { unit: "namedMonth"; month: number; year: number | null; part: Part }
);
/** A month relative to now ("months" from this one) or by name. */
type MonthRef = { months: number } | { month: number; year: number | null };

export interface TimeSpec {
  hour: number;
  meridiem: "am" | "pm" | "24" | null;
  minute: number;
  /** Minutes before or after the named clock hour ("quarter to eight"). */
  minuteOffset?: number;
}

export interface RepeatSpec {
  byDay: number[];
  byMonthDay?: number;
  count?: number;
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  /** A month rule the task schema can't hold: only its first date is kept. */
  monthRule?: MonthRule;
  /** "for 2 weeks": turned into a count once the rule is known. */
  span?: { amount: number; unit: Unit };
  /** Repeats more often than daily ("every 2 hours"): first date only. */
  unsupported?: boolean;
  until?: DaySpec;
}

export interface Phrase {
  /** "all day" marks the whole day and suppresses the default day-part hour. */
  allDay?: boolean;
  businessShift: number;
  day?: DaySpec;
  /** The hours of each day: "9-5 jan 11-15", not "9am jan 11 to 5pm jan 15". */
  eachDay?: boolean;
  end?: TimeSpec;
  /** The last of a range of days: the 21st of "dec 19-21". */
  lastDay?: DaySpec;
  /** "later this week", "after lunch" alone, "2 weeks after I finish". */
  needsDate?: boolean;
  /** "eod" suppresses an implied day-part hour but keeps an explicit clock. */
  noTime?: boolean;
  part?: DayPart;
  repeat?: RepeatSpec;
  /** Days added to `day` ("a week from friday", "the day before"). */
  shift: number;
  /** "starting next week": where a repeat (or the task) begins. */
  start?: DaySpec;
  time?: TimeSpec;
  /** "this afternoon": today even once it's over. */
  today?: boolean;
  /** Something wasn't read: a word, a number, or a second day. */
  unread?: boolean;
  /** "labor day weekend": the Saturday of that day's weekend. */
  weekendOf?: boolean;
  zone?: string;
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
export function hasWeekdayList(tokens: Token[]) {
  let count = 0;
  for (const token of tokens) {
    count += Number(weekdayOf(token) !== undefined);
    if (count === 2) {
      return true;
    }
  }
  return false;
}

const DAY_PART_ALIASES: Record<string, DayPart> = {
  afternoon: "afternoon",
  eve: "evening",
  evening: "evening",
  evenings: "evening",
  morning: "morning",
  mornings: "morning",
  night: "night",
  nights: "night",
  tonight: "night",
};
const WORKDAYS = [1, 2, 3, 4, 5];
/** "q2", "q3d", "q14d": a clinical-style repeat interval. */
const CLINICAL_REPEAT = /^q(?<interval>\d+)(?<unit>d|w|wk|m)?$/u;
/** "x10": a repeat count. */
const TIMES_SHORTHAND = /^x(?<count>\d+)$/u;
const RANGE_WORDS = new Set(["to", "until", "through", "-", "–", "and"]);
const START_WORDS = new Set(
  "starting starts start beginning begin begins from effective commencing".split(
    " "
  )
);
const UNTIL_WORDS = new Set(["until", "through", "ending", "ends"]);
const TIME_LEADS = new Set([
  ...CLOCK_CUES,
  "until",
  "to",
  "and",
  "~",
  "approx",
  "approximately",
]);

/** Words after a bare hour that make it a clock time ("4 pm", "4ish"). */
const CLOCK_MARKS = new Set(["am", "pm", "oclock", "ish", "sharp"]);
const NAMED_HOURS: Record<string, number> = { midnight: 0, noon: 12 };

type Read<T> = { value: T; length: number } | null;
const read = <T>(value: T, length = 1) => ({ value, length });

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

/** Compile word alternatives ("next|following") and optional slots ("the?")
 * so recognition only visits the matching prefix. Remember the longest hit. */
function phraseTable<T>(rules: [string, T][]) {
  interface Node {
    next: Map<string, Node>;
    value?: T;
  }
  const root: Node = { next: new Map() };
  for (const [pattern, value] of rules) {
    let parents = [root];
    for (const slot of pattern.split(" ")) {
      const optional = slot.endsWith("?");
      const names = (optional ? slot.slice(0, -1) : slot).split("|");
      const children = optional ? [...parents] : [];
      for (const parent of parents) {
        for (const name of names) {
          const child = parent.next.get(name) ?? {
            next: new Map<string, Node>(),
          };
          parent.next.set(name, child);
          children.push(child);
        }
      }
      parents = children;
    }
    for (const leaf of parents) {
      leaf.value = value;
    }
  }
  return (tokens: Token[], i: number): Read<T> => {
    let hit: Read<T> = null;
    let node = root;
    for (let at = i; ; at += 1) {
      const next = node.next.get(word(tokens[at]) ?? "");
      if (!next) {
        return hit;
      }
      if (next.value !== undefined) {
        hit = read(next.value, at - i + 1);
      }
      node = next;
    }
  };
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
    return read(token.value);
  }
  // "a", "a couple", "a few" are amounts (amountAt), not numbers.
  const value = lookup(NUMBER_WORDS, word(token));
  if (value === undefined || is(token, "a", "an", "couple", "few")) {
    return null;
  }
  // "twenty one", "forty-five"
  if (value >= 20) {
    const hyphen = is(tokens[i + 1], "-") ? 1 : 0;
    const unit = lookup(NUMBER_WORDS, word(tokens[i + 1 + hyphen]));
    if (unit !== undefined && unit >= 1 && unit <= 9) {
      return read(value + unit, 2 + hyphen);
    }
  }
  return read(value);
}

const AMOUNT_WORDS = new Set([
  "-",
  ...Object.keys(NUMBER_WORDS),
  ...Object.keys(FRACTION_WORDS),
]);

/** An amount for an offset: a number, "a", "an", "a couple (of)", "a few", "half an". */
function amountAt(tokens: Token[], i: number): Read<number> {
  const token = tokens[i];
  if (
    token?.kind !== "number" &&
    token?.kind !== "fraction" &&
    !AMOUNT_WORDS.has(word(token) ?? "")
  ) {
    return null;
  }
  const cardinal = numberAt(tokens, i);
  const fraction = fractionAt(tokens, i, cardinal);
  if (fraction) {
    return fraction;
  }
  const amount = cardinal ?? namedAmount(tokens, i);
  if (!amount || (!cardinal && amount.value > 1)) {
    return amount;
  }
  const at = i + amount.length;
  const tail = is(tokens[at], "and") && fractionAt(tokens, at + 1);
  return tail
    ? read(amount.value + tail.value, amount.length + 1 + tail.length)
    : amount;
}

const namedAmount = phraseTable<number>([
  ["a|an", 1],
  ["a|an? couple of?", 2],
  ["a|an? few of?", 3],
]);
const fractionWords = phraseTable<number>(
  Object.entries(FRACTION_WORDS).map(([name, value]) => [
    `-? ${name} -? of? a|an? -?`,
    value,
  ])
);

/** A fraction written on its own ("half-an", "three quarters of an", "½"). */
function fractionAt(
  tokens: Token[],
  i: number,
  numerator = numberAt(tokens, i)
): Read<number> {
  const token = tokens[i];
  if (token?.kind === "fraction") {
    return read(
      token.value,
      skipOptional(tokens, i + 1, "of", ["a", "an"]) - i
    );
  }
  const at = i + (numerator?.length ?? Number(is(token, "a", "an")));
  const fraction = fractionWords(tokens, at);
  return fraction && !(numerator && fraction.value === 0.5)
    ? read((numerator?.value ?? 1) * fraction.value, at - i + fraction.length)
    : null;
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

/** The end of a range: "to 3" in "2 to 3 days", "or two" in "a week or two". */
function offsetRangeEnd(
  tokens: Token[],
  i: number,
  ...joins: string[]
): Read<number> {
  const end = is(tokens[i], ...joins) ? amountAt(tokens, i + 1) : null;
  if (!end) {
    return null;
  }
  const length = 1 + end.length;
  const unit = unitAt(tokens, i + length);
  // A range of hours gives no time, so "in 2 or 3 hours" stays in the title.
  return is(tokens[i], "or") && (unit === "hour" || unit === "minute")
    ? null
    : read(end.value, length);
}

/** The unit an offset counts in, "business days" and "week or two" included. */
function offsetUnitAt(
  tokens: Token[],
  i: number
): Read<Unit | "fortnight" | "businessDay"> {
  if (businessDaysAt(tokens, i)) {
    return read("businessDay", 2);
  }
  const unit = unitAt(tokens, i);
  return (
    unit && read(unit, 1 + (offsetRangeEnd(tokens, i + 1, "or")?.length ?? 0))
  );
}

/** "in 2 weeks", "3 days from now", "in an hour and a half", "a fortnight". */
function readOffset(tokens: Token[], i: number): Read<Offset> {
  const lead = isExpected(tokens[i], OFFSET_LEADS) ? 1 : 0;
  const amount = amountAt(tokens, i + lead);
  if (!(amount || lead)) {
    return null;
  }
  let at = i + lead + (amount?.length ?? 0);
  const upper = amount && offsetRangeEnd(tokens, at, "to", "-", "–", "or");
  at += upper?.length ?? 0;
  const unit = offsetUnitAt(tokens, at);
  if (!unit) {
    return null;
  }
  at += unit.length;
  let value = amount?.value ?? 1;
  // "an hour and a half"
  const tail = is(tokens[at], "and") ? fractionAt(tokens, at + 1) : null;
  if (tail) {
    value += tail.value;
    at += 1 + tail.length;
  }
  const tailCue = elapsedSuffix(tokens, at);
  if (!(lead || tailCue)) {
    return null;
  }
  const spec = toOffset(value, unit.value, upper?.value);
  return spec && read(spec, at - i + (tailCue?.length ?? 0));
}

const elapsedSuffix = phraseTable([
  [`${OFFSET_TAIL.preposition} ${OFFSET_TAIL.anchor}`, true],
  [OFFSET_TAIL.single, true],
]);

/** A range is its first day. Of hours, its end can be on the day after. */
function toOffset(
  amount: number,
  unit: Unit | "fortnight" | "businessDay",
  upper?: number
): Offset | null {
  if (upper !== undefined && (unit === "hour" || unit === "minute")) {
    return { amount, type: "offset", unit, upper };
  }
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
    case "businessDay":
    case "month":
    case "year":
      return null;
  }
}

function yearAt(tokens: Token[], i: number): Read<number> {
  const comma = is(tokens[i], ",", "-") ? 1 : 0;
  const token = tokens[i + comma];
  if (
    token?.kind === "number" &&
    token.digits.length === 4 &&
    token.value >= 2000 &&
    token.value < 2100
  ) {
    return read(token.value, comma + 1);
  }
  return null;
}

function dayNumberAt(tokens: Token[], i: number): Read<number> {
  const the = is(tokens[i], "the") ? 1 : 0;
  const token = tokens[i + the];
  if (token?.kind === "number" && token.value >= 1 && token.value <= 31) {
    // A bare number is a day only if it's short ("3", "03"), not "930".
    return token.digits.length <= 2 ? read(token.value, the + 1) : null;
  }
  // "november third"
  const ordinal = token?.kind === "word" ? ordinalAt(token) : null;
  if (ordinal !== null) {
    return read(ordinal, the + 1);
  }
  const oh = is(token, "oh", "o") ? 1 : 0;
  const cardinal = numberAt(tokens, i + the + oh);
  return cardinal && cardinal.value >= 1 && cardinal.value <= (oh ? 9 : 31)
    ? read(cardinal.value, the + oh + cardinal.length)
    : null;
}

/** "nov 3", "november 3rd, 2026", "3 nov", "the 3rd of november". */
function readCalendarDate(
  tokens: Token[],
  i: number
): Read<Extract<DaySpec, { type: "date" }>> {
  const token = tokens[i];
  if (token?.kind === "date") {
    const { day, month, year } = token;
    return read({ type: "date", day, month, year });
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
    return withYear(tokens, i, end, { type: "date", day: day.value, month });
  }
  const day = dayNumberAt(tokens, i);
  if (!day || endsHours(tokens, i)) {
    return null;
  }
  // "28. October", "26-Oct-2026"
  const at = skipOptional(tokens, i + day.length, [".", "-"], "of");
  const monthNumber = monthOf(tokens[at]);
  return monthNumber
    ? withYear(tokens, i, at + 1, {
        type: "date",
        day: day.value,
        month: monthNumber,
      })
    : null;
}

/**
 * Whether the number before a month is the end of hours: "9-5 jan 11" and
 * "9am-5 jan 11", as days can't count down. In "3-5 jan" it's a day, and so it
 * is after another date: "dec 28 to 3 jan 27".
 */
function endsHours(tokens: Token[], i: number): boolean {
  const start = tokens[i - 2];
  const hour = clockNumber(start) ?? 0;
  return (
    RANGE_WORDS.has(word(tokens[i - 1]) ?? "") &&
    !tokens.slice(0, i).some((token) => monthOf(token)) &&
    (literalClock(start) !== null ||
      // "28-3 jan 11" starts on a day.
      (hour < 24 && hour > (clockNumber(tokens[i]) ?? 0))) &&
    readCalendarDate(tokens, i + 1) !== null
  );
}

/** A date read from `i` up to `end`, with the year that may follow. */
function withYear<const T extends object>(
  tokens: Token[],
  i: number,
  end: number,
  value: T
) {
  const year = yearAt(tokens, end);
  return read(
    { ...value, year: year?.value ?? null },
    end - i + (year?.length ?? 0)
  );
}

/** Words after an ordinal word that make it a day ("the first of", "third at 4"). */
const MONTH_DAY_FOLLOWERS = new Set(
  "of next at by on and am pm in this every each".split(" ")
);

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
  const suffix = monthDaySuffix(tokens, i + the + 1);
  return read(
    { day: value, months: suffix?.value ?? null, type: "monthDay" },
    the + 1 + (suffix?.length ?? 0)
  );
}

const monthDaySuffix = phraseTable<number | null>([
  ["of? next month", 1],
  ["of this month", 0],
  ["of the month", null],
]);

/** "friday", "this fri", "next tuesday", "the friday after next". */
function readWeekday(tokens: Token[], i: number): Read<DaySpec> {
  const lead = skipOptional(tokens, i, "the");
  const next = is(tokens[lead], "next", "following", "coming");
  const after = wordsAt(tokens, lead, "next", "next");
  const qualified = next || is(tokens[lead], "this", "on", "upcoming");
  let at = lead + Number(qualified) + Number(after);
  const weekday = weekdayOf(tokens[at]);
  if (!weekday) {
    return null;
  }
  at += 1;
  if (!qualified && is(tokens[at], "before", "after")) {
    const holiday = readHoliday(tokens, at + 1);
    if (holiday) {
      const direction = is(tokens[at], "after") ? 1 : -1;
      return read(
        { ...holiday.value, weekday: { day: weekday, direction } },
        at + 1 + holiday.length - i
      );
    }
  }
  if (lead === i && !qualified) {
    const from = skipOptional(tokens, at, ",");
    const date = readCalendarDate(tokens, from) ?? readMonthDay(tokens, from);
    if (date) {
      return read(date.value, from + date.length - i);
    }
  }
  const base = { type: "weekday" as const, weekday, after, next };
  const ending = weekdayEnding(tokens, at);
  if (ending) {
    return read({ ...base, ...ending.value }, at + ending.length - i);
  }
  // "monday next", except before a unit such as "next month".
  if (is(tokens[at], "next") && !lookup(UNIT_WORDS, word(tokens[at + 1]))) {
    return read({ ...base, next: true }, at - i + 1);
  }
  return read(base, at - i);
}

const weekdayEnding = phraseTable<{
  weeks?: number;
  after?: boolean;
  next?: boolean;
}>([
  ["after next", { after: true, next: true }],
  ["week", { after: true }],
  ["next week", { weeks: 1 }],
  ["this week", { weeks: 0 }],
  ["of? the? week after next", { weeks: 2 }],
]);

const partAt = phraseTable<Part>([
  ["last day of the?", "end"],
  ...Object.entries({
    "early|start|beginning": "start",
    end: "end",
    late: "late",
    "mid|middle": "mid",
  } as const).map(([words, part]): [string, Part] => [
    `${words} -? of? the?`,
    part,
  ]),
]);

const week = (part: WeekPart, offset: number): Period => ({
  type: "period",
  unit: "week",
  part,
  offset,
});
const daysFromToday = (days: number): DaySpec => ({ type: "relative", days });
const fixedDays: [string, DaySpec][] = [
  ["now|today|tonight", daysFromToday(0)],
  ["tomorrow", daysFromToday(1)],
  ["yesterday", daysFromToday(-1)],
  ["the? day after tomorrow", daysFromToday(2)],
];
for (const [unit, short] of [
  ["month", "eom"],
  ["quarter", "eoq"],
  ["week", "eow"],
  ["year", "eoy"],
] as const) {
  const name = unit === "quarter" ? "quarter|qtr" : unit;
  const end: Period = { type: "period", unit, part: "end", offset: 0 };
  fixedDays.push(
    [short, end],
    [`${name} end`, end],
    [`the ${name}|${short} end`, end]
  );
}
for (const quarter of [1, 2, 3, 4]) {
  const end: Period = {
    type: "period",
    unit: "namedMonth",
    month: quarter * 3,
    year: null,
    part: "end",
  };
  fixedDays.push(
    [`q${quarter} end`, end],
    [`the? end -? of? the? q${quarter}`, end],
    [`the? last day of the? q${quarter}`, end]
  );
}
const fixedDayAt = phraseTable(fixedDays);

/** "early next week", "end of the month", "this weekend". */
function readPeriod(tokens: Token[], i: number): Read<DaySpec> {
  let at = skipOptional(tokens, i, "the");
  const { length: prefix, value: part } =
    partAt(tokens, at) ?? read<Part>("whole", 0);
  at += prefix;
  const offset = Number(is(tokens[at], "next", "following", "coming"));
  const named = offset > 0 || is(tokens[at], "this", "current");
  at += Number(named);
  if (part === "whole" && !named && word(tokens[at]) !== "weekend") {
    return null;
  }
  // Only the end of these is read, not "mid quarter" or "early next day".
  if (part !== "end" && is(tokens[at], "workweek", "quarter", "qtr", "day")) {
    return null;
  }
  const spec = periodSpec(word(tokens[at]) ?? "", part, named, offset);
  if (spec) {
    return read(spec, at - i + 1);
  }
  return part === "whole" ? null : namedMonth(tokens, i, at, part);
}

/** `named` is "this" or "next", which "end of the workweek" can go without. */
function periodSpec(
  unit: string,
  part: Part,
  named: boolean,
  offset: number
): DaySpec | null {
  switch (unit) {
    case "weekend":
    case "weekends":
      return week(part === "end" ? "weekendEnd" : "weekend", offset);
    case "workweek":
      return named
        ? week("workweekEnd", offset)
        : {
            type: "weekday",
            weekday: 5,
            weeks: offset,
            after: false,
            next: false,
          };
    case "quarter":
    case "qtr":
      return { type: "period", unit: "quarter", part, offset };
    case "week":
    case "month":
    case "year":
      return { type: "period", unit, part, offset };
    case "day":
      return { type: "relative", days: 0 };
    default:
      return null;
  }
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
  const result = withYear(tokens, i, at + 1, {
    type: "period",
    unit: "namedMonth",
    month,
    part,
  });
  // A bare "may" is often a verb or a name.
  return part === "whole" &&
    month === 5 &&
    !allowBareMay &&
    at === i &&
    !result.value.year
    ? null
    : result;
}

const nthAt = (token: Token | undefined) =>
  is(token, "final") ? -1 : ordinalAt(token, true);

/** "1st and 3rd", "last", "2nd & final": the ordinals of a month rule. */
function ordinalListAt(tokens: Token[], i: number): Read<number[]> {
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
  return nths.length > 0 ? read(nths, at - i) : null;
}

const nthKindAt = phraseTable<MonthRule["day"]>([
  ["business|work|working day", "business"],
  ["day", "calendar"],
  ["weekday", "business"],
  ["weekend", 6],
  ...WEEKDAYS.map((name, i): [string, number] => [name, i + 1]),
]);

/**
 * "of next month", "of october", "of each month": which month a rule is in.
 * `length` is 0 when no month is named.
 */
function nthMonthAt(
  tokens: Token[],
  i: number
): { length: number; month: MonthRef; repeats: boolean } {
  const lead = is(tokens[i], "of", "in");
  const from = i + Number(lead);
  const modifier = tokens[from];
  const repeats = is(modifier, "each", "every");
  const months = Number(is(modifier, "next"));
  const at = skipOptional(tokens, from, [
    "the",
    "this",
    "each",
    "every",
    "a",
    "next",
  ]);
  const named = monthOf(tokens[at]);
  if (named) {
    const date = withYear(tokens, i, at + 1, { month: named });
    return { length: date.length, month: date.value, repeats };
  }
  const length = at > i && is(tokens[at], "month") ? at + 1 - i : 0;
  return { length, month: { months }, repeats };
}

/**
 * Days by position in a month: "the first monday of next month", "last
 * friday of the month", "the last day of october", "2nd and 4th wednesday",
 * "first business day of each month". `requireMonth`: only "first friday" and
 * with "of … month" (outside monthly repeats "the 1st" is a plain day).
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
  const implicit = wordsAt(tokens, at, ["each", "every", "a"], "month");
  const { length, month, repeats } = implicit
    ? { length: 2, month: { months: 0 }, repeats: true }
    : nthMonthAt(tokens, at);
  // A single bare ordinal is a plain day ("the 15th", "13th friday"), read
  // elsewhere.
  if (
    (requireMonth &&
      length === 0 &&
      (typeof day !== "number" || nths.some((nth) => nth > 4))) ||
    (!(implicit || kind) && (nths.length === 1 || nths.some((nth) => nth < 1)))
  ) {
    return null;
  }
  return read(
    { day, month, nths, repeats, type: "monthRule" },
    at + length - i
  );
}

/** Holidays by name; "christmas eve", "the day after thanksgiving". */
function readHoliday(tokens: Token[], i: number): Read<Holiday> {
  const at = skipOptional(tokens, i, ["on", "the"]);
  const holiday = holidayAt(tokens, at);
  if (!holiday) {
    return null;
  }
  const next = at + holiday.length;
  if (is(tokens[at], "winter", "winters") && is(tokens[next], "break")) {
    return null;
  }
  const afterDay = skipOptional(tokens, next, "day");
  const eve = is(tokens[afterDay], "eve");
  return withYear(tokens, i, afterDay + Number(eve), {
    type: "holiday",
    dateInYear: holiday.value,
    eve,
  });
}

const holidayAt = phraseTable(
  Object.entries(HOLIDAYS).map(([name, rule]) => [
    name.replaceAll(/[^ |]+/gu, (w) => `${w}|${w}s`),
    rule,
  ])
);

/**
 * Whether the words after the bare hour read from `i` (`length` tokens) make
 * it a clock time: am/pm, the rest of a range ("2-3pm", "9 to 11:30"), a day
 * part ("4 in the afternoon"), a weekday or a time zone.
 */
function isMarkedHour(tokens: Token[], i: number, length: number) {
  const next = i + length;
  return (
    CLOCK_MARKS.has(word(tokens[next]) ?? "") ||
    isRangeAfter(tokens, i, length) ||
    isPartAfter(tokens, next) ||
    weekdayOf(tokens[skipOptional(tokens, next, "on")]) !== undefined ||
    readZone(tokens, next) !== null
  );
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
  const literal = literalClock(first);
  if (literal) {
    return first?.kind === "time"
      ? withMeridiemWord(tokens, i, lead + 1, literal)
      : read(literal, lead + 1);
  }
  const relative = relativeClock(tokens, at, is(tokens[i], "from", "between"));
  if (relative) {
    return read(relative.value, lead + relative.length);
  }
  const military = militaryTime(first, lead > 0);
  if (military) {
    return withMeridiemWord(tokens, i, lead + 1, military);
  }
  const number = clockNumber(first);
  if (number === null || number > 24) {
    return null;
  }
  // "by 3 november": a day, not 3 o'clock.
  if (
    monthOf(tokens[skipOptional(tokens, at + 1, ".")]) &&
    !endsHours(tokens, at)
  ) {
    return null;
  }
  // "nine forty five", "four thirty", "6 30"
  const minutes = minuteWordsAt(tokens, at + 1);
  const length = lead + 1 + (minutes?.length ?? 0);
  const spec = clock(number, minutes?.value, number > 12 ? "24" : null);
  // A bare number is a time after a clock lead ("at 4"), a day ("tmrw 3"),
  // with minutes ("4 30") or before words that make it one.
  if (!(lead || minutes || afterDay || isMarkedHour(tokens, i, length))) {
    return null;
  }
  return withMeridiemWord(tokens, i, length, spec);
}

/** Military "0800", "1530". A possible year like "2030" needs a clock cue. */
function militaryTime(
  number: Token | undefined,
  lead: boolean
): TimeSpec | null {
  if (number?.kind !== "number" || number.ordinal || number.digits.length < 3) {
    return null;
  }
  const hour = Math.floor(number.value / 100);
  const minute = number.value % 100;
  if (
    hour <= 23 &&
    minute <= 59 &&
    (lead || number.digits.startsWith("0") || hour < 20)
  ) {
    const bare = number.digits.length === 3 && hour >= 1;
    return clock(hour, minute, bare ? null : "24");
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

/**
 * Whether the minutes read from `i` are the first hour of a range instead.
 * "five to six" is a relative clock. Digits before a later hour ("5 to
 * 6"), an explicit range cue or a following clock such as "6pm" make a
 * range, while "ten to eight pm" keeps its spoken reading.
 */
function startsHourRange(
  tokens: Token[],
  i: number,
  minutes: NonNullable<Read<number>>,
  explicitRange: boolean
) {
  const to = i + minutes.length;
  const start = clockNumber(tokens[i]);
  if (!is(tokens[to], "to") || start === null || start > 24) {
    return false;
  }
  const end = tokens[to + 1];
  const endHour = clockNumber(end);
  const climbs = endHour !== null && start < endHour;
  return (
    explicitRange ||
    (climbs &&
      (tokens[i]?.kind === "number" || is(tokens[to + 2], "am", "pm"))) ||
    (start <= 12 && end?.kind === "time") ||
    minutes.value % 5 !== 0
  );
}

/** "quarter to 5", "half past 3", "10 past 4", "half nine", "twenty to six". */
function relativeClock(
  tokens: Token[],
  i: number,
  explicitRange: boolean
): Read<TimeSpec> {
  const amount = clockMinutesAt(tokens, i);
  if (!amount || startsHourRange(tokens, i, amount, explicitRange)) {
    return null;
  }
  const { length, value: minutes } = amount;
  const toward = is(tokens[i + length], "to", "before");
  const past = is(tokens[i + length], "past", "after");
  // British "half nine" is 9:30; other amounts need "past" or "to".
  if (!(toward || past) && minutes !== 30) {
    return null;
  }
  const hourAt = i + length + (toward || past ? 1 : 0);
  const token = tokens[hourAt];
  const time = literalClock(token) ?? bareHour(token);
  return (
    time &&
    withMeridiemWord(tokens, i, hourAt + 1 - i, {
      ...time,
      minuteOffset: toward ? -minutes : minutes,
    })
  );
}

/** The minutes before an hour: "half", "quarter", "a quarter", "10 past", "twenty to". */
function clockMinutesAt(tokens: Token[], i: number): Read<number> {
  const named = clockFractionAt(tokens, i);
  if (named) {
    return named;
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

const clockFractionAt = phraseTable<number>([
  ["half", 30],
  ["a? quarter", 15],
]);

function clock(
  hour: number,
  minute = 0,
  meridiem: TimeSpec["meridiem"] = null
): TimeSpec {
  return { hour, minute, meridiem };
}

function literalClock(token: Token | undefined): TimeSpec | null {
  if (token?.kind === "time") {
    return token;
  }
  const hour = lookup(NAMED_HOURS, word(token));
  return hour === undefined ? null : clock(hour, 0, "24");
}

function bareHour(token: Token | undefined): TimeSpec | null {
  if (token?.kind === "number" && token.digits.length >= 3) {
    return null;
  }
  const hour = clockNumber(token);
  return hour !== null && hour >= 1 && hour <= 12 ? clock(hour) : null;
}

function clockNumber(token: Token | undefined): number | null {
  if (token?.kind === "number") {
    return token.ordinal ? null : token.value;
  }
  const text = word(token);
  const value = lookup(NUMBER_WORDS, text);
  return value !== undefined &&
    value >= 1 &&
    value <= 24 &&
    text !== "a" &&
    text !== "an"
    ? value
    : null;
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
    return read(token.value);
  }
  if (is(token, "oh", "o")) {
    const digit = numberAt(tokens, i + 1);
    return digit && digit.value < 10
      ? read(digit.value, 1 + digit.length)
      : null;
  }
  return minuteWords(tokens, i);
}

const minuteWords = phraseTable<number>([
  ["oclock", 0],
  ["fifteen", 15],
  ["twenty", 20],
  ["thirty", 30],
  ["forty", 40],
  ["fifty", 50],
  ["twenty -? five", 25],
  ["forty -? five", 45],
  ["fifty -? five", 55],
]);

function isPartAfter(tokens: Token[], i: number) {
  const at = wordsAt(tokens, i, "in", "the") ? i + 2 : i;
  return (
    lookup(DAY_PART_ALIASES, word(tokens[at])) !== undefined ||
    is(tokens[at], "today", "tomorrow")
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
      return read(value, total);
    }
    if ((text === "am" || text === "pm") && value.meridiem !== "24") {
      if (value.hour < 1) {
        return null;
      }
      value = { ...value, meridiem: text };
    }
    total += 1;
  }
}

/** A time zone after a time: "PT", "EST", "london time", "NY time". */
const zoneAt = phraseTable(Object.entries(ZONES));
function readZone(tokens: Token[], i: number): Read<string> {
  const at = skipOptional(tokens, i, "in");
  const place = zoneAt(tokens, at);
  if (!place) {
    return null;
  }
  const time = is(tokens[at + place.length], "time");
  return place.value.city && at === i && !time
    ? null
    : read(place.value.zone, at - i + place.length + Number(time));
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
  return days.length > 0 ? read([...new Set(days)], last - i) : null;
}

const daySetAt = phraseTable<number[]>([
  ["mwf", [1, 3, 5]],
  ["tr|tth", [2, 4]],
  ["weekday|weekdays|weeknight|weeknights", WORKDAYS],
  ["weekends", [6, 7]],
  ["school|business|work|working days|day|nights", WORKDAYS],
]);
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
  const set = daySetAt(tokens, i);
  if (set) {
    return set;
  }
  const days: number[] = [];
  let at = i;
  for (; at < tokens.length; at += 2) {
    const day = lookup(DAY_LETTERS, word(tokens[at]));
    if (day === undefined) {
      break;
    }
    days.push(day);
    if (!is(tokens[at + 1], "/", "-")) {
      at += 1;
      break;
    }
  }
  if (days.length < 2) {
    return null;
  }
  const workweek =
    days.length === 2 &&
    days[0] === 1 &&
    days[1] === 5 &&
    is(tokens[i + 1], "-");
  return read(workweek ? WORKDAYS : days, at - i);
}

type RepeatRead = Read<RepeatSpec & { part?: DayPart }>;

const repeatOf = (
  length: number,
  freq: RepeatSpec["freq"],
  fields: Partial<RepeatSpec> = {},
  part?: DayPart
): RepeatRead =>
  read({ freq, byDay: [], interval: 1, ...fields, part }, length);

type Cadence = readonly [RepeatSpec["freq"], number];
const UNIT_CADENCES = {
  day: ["DAILY", 1],
  week: ["WEEKLY", 1],
  month: ["MONTHLY", 1],
  year: ["YEARLY", 1],
  quarter: ["MONTHLY", 3],
  fortnight: ["WEEKLY", 2],
} as const satisfies Record<string, Cadence>;
const cadenceOf = (unit: string | null | undefined) =>
  lookup(UNIT_CADENCES, unit === "quarters" ? "quarter" : unit);
const cadenceAt = phraseTable<Cadence>([
  ["daily|nightly", UNIT_CADENCES.day],
  ["weekly", UNIT_CADENCES.week],
  ["monthly", UNIT_CADENCES.month],
  ["annual|yearly", UNIT_CADENCES.year],
  ["quarterly", UNIT_CADENCES.quarter],
  ["biweekly|fortnightly", UNIT_CADENCES.fortnight],
  ["bimonthly", ["MONTHLY", 2]],
  ["semiannually", ["MONTHLY", 6]],
  ...Object.entries(UNIT_WORDS).flatMap(([name, unit]): [string, Cadence][] => {
    const cadence = cadenceOf(unit);
    return cadence ? [[`once a|per|every|each ${name}`, cadence]] : [];
  }),
]);

function readRepeat(
  tokens: Token[],
  i: number,
  repeating: boolean
): RepeatRead {
  const cadence = cadenceAt(tokens, i);
  if (cadence) {
    const [freq, interval] = cadence.value;
    return repeatOf(
      cadence.length,
      freq,
      { interval },
      is(tokens[i], "nightly") ? "night" : undefined
    );
  }
  const clinical = CLINICAL_REPEAT.exec(word(tokens[i]) ?? "");
  if (clinical) {
    const unit = clinical[2] ?? word(tokens[i + 1]);
    const freq = cadenceOf(
      unit === "m" ? "month" : lookup(UNIT_WORDS, unit)
    )?.[0];
    if (freq && freq !== "YEARLY") {
      return repeatOf(clinical[2] ? 1 : 2, freq, {
        interval: Number(clinical[1]),
      });
    }
  }
  return (
    readEvery(tokens, i) ??
    readWeekdayRepeat(tokens, i, repeating) ??
    readMonthlyOrdinal(tokens, i)
  );
}

/** "mondays", "on weekdays", "[R:12 hours]". */
function readWeekdayRepeat(
  tokens: Token[],
  i: number,
  repeating: boolean
): RepeatRead {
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

function readSpanInterval(tokens: Token[]): RepeatRead {
  const amount = amountAt(tokens, 0);
  if (!(amount && Number.isInteger(amount.value))) {
    return null;
  }
  const unit = lookup(UNIT_WORDS, word(tokens[amount.length]));
  if (!unit) {
    return null;
  }
  const freq = cadenceOf(unit)?.[0];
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
): NonNullable<Read<number>> {
  if (is(tokens[at], "other")) {
    return read(2);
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
    return read(ordinal);
  }
  const amount = amountAt(tokens, at);
  const unit = amount && unitAt(tokens, at + amount.length);
  if (amount && (unit === "hour" || unit === "minute")) {
    return amount;
  }
  const number = numberAt(tokens, at) ?? amount;
  return number && Number.isInteger(number.value) && !is(tokens[at], "a", "an")
    ? number
    : read(1, 0);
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
  const interval = everyIntervalAt(tokens, at);
  return readEveryUnit(tokens, i, at + interval.length, interval.value);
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
  const unit = lookup(UNIT_WORDS, text) ?? text;
  const cadence = cadenceOf(unit);
  if (cadence) {
    const [freq, scale] = cadence;
    return repeatOf(length, freq, { interval: interval * scale });
  }
  // "every morning", "every night", "every weekday morning"
  const part = lookup(DAY_PART_ALIASES, text);
  if (part) {
    return repeatOf(length, "DAILY", { interval }, part);
  }
  const set =
    text === "weekend"
      ? read([6, 7])
      : (readDaySet(tokens, at) ?? readWeekdayList(tokens, at));
  if (set) {
    const after = at + set.length;
    const on = is(tokens[after], "on")
      ? readWeekdayList(tokens, after + 1)
      : null;
    const subset =
      on?.value.every((weekday) => set.value.includes(weekday)) && on;
    return repeatOf(after - i + (subset ? 1 + subset.length : 0), "WEEKLY", {
      byDay: (subset || set).value,
      interval,
    });
  }
  if (unit === "hour" || unit === "minute") {
    return repeatOf(length, "DAILY", { unsupported: true });
  }
  // Leave the calendar date for the day reader so it anchors the repeat.
  return (
    readCalendarDate(tokens, at) && repeatOf(at - i, "YEARLY", { interval })
  );
}

type Marker = "start" | "until" | "through" | "range" | null;

/**
 * Whether `token` can only start a day. In a repeat ("mon wed fri"), a
 * weekday may be one of its days instead.
 */
function isDateHead(token: Token | undefined, repeating: boolean) {
  return (
    token?.kind === "date" ||
    (DATE_HEADS.has(word(token) ?? "") && !(repeating && weekdayOf(token)))
  );
}

export function parsePhrase(tokens: Token[], repeating = false): Phrase {
  const phrase: Phrase = { businessShift: 0, shift: 0 };
  let marker: Marker = null;
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i];
    const other: Read<Marker> | false =
      !isDateHead(token, repeating) &&
      (readIdiom(tokens, phrase, i, marker) ??
        readMarker(tokens, phrase, i, repeating) ??
        readClause(tokens, phrase, i, marker, repeating));
    const clause: Read<Marker> =
      other || readDayClause(tokens, i, phrase, marker);
    if (clause) {
      marker = clause.value;
      i += clause.length;
    } else {
      const unread =
        token?.kind !== "symbol" && !FILLER_WORDS.has(word(token) ?? "");
      // Date markers reach past prose ("until my exam on Dec 8"), but not past
      // an hour ("9 until 5 next week").
      if (
        is(token, "before", "after", "dinner", "breakfast") ||
        (marker === "until" && bareHour(token)) ||
        (marker === "range" && unread)
      ) {
        marker = null;
      }
      phrase.unread ||= unread;
      i += 1;
    }
  }
  endRepeatWithWeek(phrase);
  return phrase;
}

/**
 * "every evening this week", "mon-fri next week": in that week alone. "Every
 * friday next week" and "every other mon and wed next week" only start there.
 */
function endRepeatWithWeek({ day, repeat }: Phrase) {
  if (
    repeat &&
    isWholeWeek(day) &&
    (day.offset === 0 ||
      repeat.freq === "DAILY" ||
      (repeat.byDay.length > 1 && repeat.interval === 1))
  ) {
    repeat.until ??= week("end", day.offset);
  }
}

/** "this week", "next week": not its start, its end or its weekend. */
export function isWholeWeek(
  day: DaySpec | undefined
): day is Extract<Period, { unit: "week" }> {
  return day?.type === "period" && day.unit === "week" && day.part === "whole";
}

const DATE_HEADS = new Set([
  ...MONTHS,
  ...WEEKDAYS,
  "today",
  "now",
  "yesterday",
  "tonight",
  "tomorrow",
]);
/** What can come after "7 days after": completion, not a date. */
const COMPLETION_WORDS =
  "i completion completing finishing done it each every last the my".split(" ");
const MEAL_WORDS = "lunch dinner breakfast work school bed class".split(" ");
/** Words that join date expressions without saying anything themselves. */
const FILLER_WORDS = new Set(
  "this on at the in of by due around about and next every".split(" ")
);

function readIdiom(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker
): Read<null> {
  const first = tokens[i];
  // "all day", "all-day": not "every day".
  const dash = is(tokens[i + 1], "-") ? 1 : 0;
  if (is(first, "all") && is(tokens[i + 1 + dash], "day")) {
    phrase.allDay = true;
    return read(null, 2 + dash);
  }
  const the = is(first, "the") ? 1 : 0;
  if (wordsAt(tokens, i + the, "week", "after", "next")) {
    placeDay(phrase, { amount: 14, type: "offset", unit: "day" }, marker);
    return read(null, the + 3);
  }
  if (wordsAt(tokens, i, "later", "this", ["week", "month"])) {
    if (phrase.repeat) {
      phrase.repeat.until ??= {
        type: "period",
        unit: is(tokens[i + 2], "week") ? "week" : "month",
        part: "end",
        offset: 0,
      };
    } else {
      phrase.needsDate = true;
    }
    return read(null, 3);
  }
  if (wordsAt(tokens, i, ["after", "before"], MEAL_WORDS)) {
    if (is(tokens[i + 1], "lunch")) {
      if (is(first, "after")) {
        phrase.time ??= clock(13, 0, "24");
        phrase.needsDate ||= i === 0 && tokens.length === 2;
      } else {
        phrase.noTime = true;
      }
    }
    return read(null, 2);
  }
  return readCompletionGap(tokens, phrase, i);
}

function readCompletionGap(
  tokens: Token[],
  phrase: Phrase,
  i: number
): Read<null> {
  // Completion-based repeats ("7 days after I finish") have no calendar anchor.
  const gap = amountAt(tokens, i);
  if (
    gap &&
    lookup(UNIT_WORDS, word(tokens[i + gap.length])) &&
    wordsAt(tokens, i + gap.length + 1, ["after", "from"], COMPLETION_WORDS)
  ) {
    phrase.needsDate = true;
    let end = i + 1;
    while (end < tokens.length && !START_WORDS.has(word(tokens[end]) ?? "")) {
      end += 1;
    }
    return read(null, end - i);
  }
  return null;
}

function readClause(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  marker: Marker,
  repeating: boolean
): Read<Marker> {
  const consumed =
    readRepeatLength(tokens, phrase, i) ||
    readRepeatRule(tokens, phrase, i, marker, repeating);
  if (consumed) {
    return read(null, consumed);
  }
  const shift = readShift(tokens, i);
  if (shift) {
    phrase[shift.value.field] += shift.value.days;
    return read(null, shift.length);
  }
  const dates = readSharedMonth(tokens, phrase, i);
  if (dates) {
    return read("range", dates);
  }
  const afterTime = phrase.time && readAfterTime(tokens, phrase, i);
  if (afterTime) {
    return read(null, afterTime);
  }
  // "jan 11 to 15", before "to 15" is read as 3 PM.
  const to = is(tokens[i], "to") ? 1 : 0;
  if (readLastMonthDay(tokens, phrase, i + to)) {
    return read("range", 1 + to);
  }
  // "after 2 days" and "2 to 3 days from now" are offsets. "after 2" and
  // "2 to 3" are clocks.
  const offset = readOffset(tokens, i);
  if (offset) {
    return readDayClause(tokens, i, phrase, marker, offset);
  }
  const time = readTime(tokens, i, !!phrase.day || marker === "start");
  if (time) {
    if (!phrase.time) {
      phrase.time = time.value;
    } else if (!phrase.end && marker === "range") {
      phrase.end = time.value;
    }
    const range = !phrase.end && is(tokens[i], "from", "between");
    return read(range ? "range" : null, time.length);
  }
  return null;
}

function readDayClause(
  tokens: Token[],
  i: number,
  phrase: Phrase,
  marker: Marker,
  day = readDay(tokens, i, marker === "through")
): Read<Marker> {
  if (!day) {
    const tail = readDayTail(tokens, phrase, i);
    return tail ? read(null, tail) : null;
  }
  if (
    day.value.type === "monthRule" &&
    day.value.repeats &&
    marker !== "until" &&
    marker !== "through" &&
    marker !== "start"
  ) {
    // "the first tuesday of each month": a monthly rule the schema can't hold.
    mergeRepeat(phrase, {
      freq: "MONTHLY",
      byDay: [],
      interval: 1,
      monthRule: day.value,
    });
    return read(null, day.length);
  }
  if (
    phrase.day &&
    RANGE_END_TYPES.has(day.value.type) &&
    !phrase.repeat &&
    !marker &&
    closesDayRange(tokens, i, day, phrase)
  ) {
    // "dec 22 - jan 2", "fri 6pm through sun 6pm": a clock after it ends
    // the range.
    phrase.lastDay ??= day.value;
    return read("range", day.length);
  }
  placeDay(phrase, day.value, marker);
  // "labor day weekend", "july 4th weekend"
  if (
    is(tokens[i + day.length], "weekend") &&
    !(day.value.type === "period" && day.value.unit === "week")
  ) {
    phrase.weekendOf = true;
    return read(null, day.length + 1);
  }
  if (word(tokens[i + day.length - 1]) === "tonight") {
    phrase.part ??= "night";
  }
  return read(null, day.length);
}

/**
 * "mon-fri" is a weekly repeat's days (weekdayList). "fri 6pm - sun 6pm" or
 * "9am mon to 5pm wed", with a clock at both ends, "fri 4pm to mon", "next
 * mon to fri", "9-5 this mon to fri" and "mon until fri" are one stretch. The
 * hours of "9-5 mon-fri" are each day's, but "10pm-6am fri to sat" is one
 * night. `i` is the second day.
 */
function closesDayRange(
  tokens: Token[],
  i: number,
  { value, length }: NonNullable<Read<DaySpec>>,
  phrase: Phrase
) {
  // "9am mon to 5pm wed": the end's clock comes before its day.
  const gap = phrase.end && literalClock(tokens[i - 1]) ? i - 2 : i - 1;
  if (is(tokens[gap], "and")) {
    // Adjacent days ("today and tomorrow") are one continuous range.
    return (
      wordsAt(tokens, gap - 1, "today", "and", "tomorrow") ||
      tokens.slice(0, gap).some((t) => is(t, "between"))
    );
  }
  if (!endsRange(tokens[gap])) {
    return false;
  }
  if (value.type !== "weekday" || phrase.day?.type !== "weekday") {
    return true;
  }
  const after = readTime(tokens, i + length, true);
  return Boolean(
    phrase.day.next ||
    value.next ||
    (is(tokens[gap - 2], "this") &&
      (phrase.end ||
        (after && endsRange(tokens[i + length + after.length])))) ||
    (phrase.end && !phrase.eachDay) ||
    (phrase.time && (after || literalClock(tokens[i - 2]))) ||
    is(tokens[gap], "until")
  );
}

/** Days that can end a range: not "eow" or "next month". */
const RANGE_END_TYPES = new Set<DaySpec["type"]>([
  "date",
  "monthDay",
  "relative",
  "weekday",
]);
const RANGE_GAPS = new Set(["to", "-", "–", "through", "until"]);

/** Whether `token` joins a range's first day to its last. */
function endsRange(token: Token | undefined) {
  return RANGE_GAPS.has(word(token) ?? "");
}

/** "19–21 December", or two adjacent dates ("Jan 16 and 17"). */
function readSharedMonth(tokens: Token[], phrase: Phrase, i: number) {
  const first = tokens[i];
  if (phrase.repeat || phrase.lastDay || phrase.time) {
    return 0;
  }
  if (phrase.day?.type === "date" && is(first, "and", "&")) {
    const last = tokens[i + 1];
    if (
      last?.kind === "number" &&
      last.value <= 31 &&
      last.value === phrase.day.day + 1 &&
      i + 2 === tokens.length
    ) {
      phrase.lastDay = { ...phrase.day, day: last.value };
      return 2;
    }
  }
  if (
    phrase.day ||
    first?.kind !== "number" ||
    !endsRange(tokens[i + 1]) ||
    !monthOf(tokens[i + 3])
  ) {
    return 0;
  }
  const last = readCalendarDate(tokens, i + 2);
  if (!last || first.value < 1 || first.value >= last.value.day) {
    return 0;
  }
  phrase.day = { ...last.value, day: first.value };
  phrase.lastDay = last.value;
  return 2 + last.length;
}

/**
 * The last day of "dec 19-21" or "dec 19 through 21": a bare day of the
 * month after a date's range word, not the clock "21". In a repeat
 * ("every weekday 8:30am, nov 2-20") it's where the repeat ends.
 */
function readLastMonthDay(tokens: Token[], phrase: Phrase, i: number) {
  // A repeat's "starting nov 2-20" holds its first day in `start`.
  const day = phrase.day ?? phrase.start;
  const token = tokens[i];
  if (
    day?.type !== "date" ||
    phrase.lastDay ||
    token?.kind !== "number" ||
    token.value > 31 ||
    token.value <= day.day ||
    !endsRange(tokens[i - 1]) ||
    // In "19 Dec 9am to 21 Dec 5pm", read the whole second date.
    monthOf(tokens[i + 1]) ||
    (readTime(tokens, i, true)?.length ?? 1) > 1
  ) {
    return false;
  }
  const lastDay = { ...day, day: token.value };
  if (phrase.repeat) {
    phrase.repeat.until ??= lastDay;
  } else {
    phrase.lastDay = lastDay;
  }
  return true;
}

/** "starting", "until": where the next day goes. */
function readMarker(
  tokens: Token[],
  phrase: Phrase,
  i: number,
  repeating: boolean
): Read<Marker> {
  const text = word(tokens[i]) ?? "";
  if (
    START_WORDS.has(text) &&
    !(text === "from" && !phrase.time && readTime(tokens, i + 1, true) !== null)
  ) {
    return read("start");
  }
  if (text === "as" && is(tokens[i + 1], "of")) {
    return read("start", 2);
  }
  if (
    UNTIL_WORDS.has(text) &&
    (phrase.repeat || repeating) &&
    // "Every friday 1pm till 2pm" ends that day, "till march" and "till 3 weeks
    // from now" the repeat.
    !(phrase.time && readTime(tokens, i + 1, true) && !unitAt(tokens, i + 2))
  ) {
    const up = is(tokens[i + 1], "on", "to") ? 1 : 0;
    return read(text === "through" ? "through" : "until", 1 + up);
  }
  return null;
}

/** How long a repeat runs: "for 2 weeks", "for 6 sessions", "10 times", "x10". */
const COUNT_WORDS = "times sessions occurrences".split(" ");
const SESSION_WORDS = [...COUNT_WORDS, "rounds", "classes", "lessons", "calls"];

const repeatLengthLead = phraseTable([
  ["for|x the? next?", true],
  ["stop|end after the? next?", true],
]);
function readRepeatLength(tokens: Token[], phrase: Phrase, i: number) {
  const { repeat } = phrase;
  if (!repeat) {
    return null;
  }
  const times = TIMES_SHORTHAND.exec(word(tokens[i]) ?? "");
  if (times) {
    repeat.count = Number(times[1]);
    return 1;
  }
  const lead = repeatLengthLead(tokens, i);
  let at = i + (lead?.length ?? 0);
  const amount = lead ? amountAt(tokens, at) : numberAt(tokens, at);
  if (!amount) {
    return null;
  }
  at += amount.length;
  if (is(tokens[at], ...(lead ? SESSION_WORDS : COUNT_WORDS))) {
    repeat.count = amount.value;
    return at + 1 - i;
  }
  const unit = lead && unitAt(tokens, at);
  if (unit && unit !== "hour" && unit !== "minute") {
    repeat.span =
      unit === "fortnight"
        ? { amount: amount.value * 2, unit: "week" }
        : { amount: amount.value, unit };
    return at + 1 - i;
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
  // "every day starting monday": the day after "starting" is where a daily
  // or monthly repeat starts, not a day it repeats on. A weekly one takes it
  // ("every monday [S:thursday]" is both days).
  const startsRepeat =
    marker === "start" && phrase.repeat && phrase.repeat.freq !== "WEEKLY";
  let repeat = readRepeat(tokens, i, repeating && !startsRepeat);
  // "every weekday starting monday": a day the weekly repeat has already.
  const repeatDays = phrase.repeat?.byDay ?? [];
  if (
    marker === "start" &&
    repeat?.value.byDay.length &&
    repeat.value.byDay.every((day) => repeatDays.includes(day))
  ) {
    repeat = readRepeat(tokens, i, false);
  }
  if (repeat) {
    mergeRepeat(phrase, repeat.value);
    phrase.part ??= repeat.value.part;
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

/** After a time: its zone ("3pm ET") or a range end ("2-4pm", "10 till noon"). */
function readAfterTime(tokens: Token[], phrase: Phrase, i: number) {
  const zone = readZone(tokens, i);
  if (zone) {
    phrase.zone = zone.value;
    return zone.length;
  }
  const text = word(tokens[i]) ?? "";
  if (
    phrase.end ||
    !RANGE_WORDS.has(text) ||
    // "9am and 3pm" are two times; "between 9 and 3" is a range.
    (text === "and" &&
      !tokens.slice(0, i).some((token) => is(token, "between")))
  ) {
    return null;
  }
  const end = readTime(tokens, i + 1, true);
  if (!end) {
    return null;
  }
  phrase.end = end.value;
  phrase.eachDay = !(
    (phrase.day && !phrase.lastDay) ||
    crossesMidnight(phrase)
  );
  return 1 + end.length;
}

function readDayTail(tokens: Token[], phrase: Phrase, i: number) {
  const part = readPart(tokens, i);
  if (part) {
    phrase.part = part.value;
    phrase.today ||= is(tokens[i], "this");
    if (is(tokens[i + part.length - 1], "tonight")) {
      phrase.day ??= { days: 0, type: "relative" };
    }
    return part.length;
  }
  if (is(tokens[i], "eod", "eob")) {
    phrase.day ??= { type: "endOfDay" };
    phrase.noTime = true;
    return 1;
  }
  if (wordsAt(tokens, i, "first", "thing")) {
    phrase.part = "morning";
    return 2;
  }
  if (is(tokens[i], "lunch")) {
    // In "Dec 15 lunch at 1pm" the explicit clock takes precedence.
    if (!readTime(tokens, i + 1, !!phrase.day)) {
      phrase.time ??= clock(12, 0, "24");
    }
    return 1;
  }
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
  const time = !phrase.time && bareHour(lone);
  if (!time) {
    return null;
  }
  phrase.time = time;
  return 1;
}

const SHIFT_DAYS: Partial<Record<Unit, number>> = { day: 1, week: 7 };

/** "a week from", "2 days after", "3 days before", "the day after". */
function readShift(
  tokens: Token[],
  i: number
): Read<{ field: "businessShift" | "shift"; days: number }> {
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
  return read(
    { field: business ? "businessShift" : "shift", days: shift },
    at - i + 1
  );
}

const readPart = phraseTable<DayPart>([
  ["am", "morning"],
  ["pm", "afternoon"],
  ...Object.entries(DAY_PART_ALIASES).map(([name, part]): [string, DayPart] => [
    `in|at|this|during? the? early|late? ${name}`,
    part,
  ]),
]);

function readDay(tokens: Token[], i: number, through: boolean): Read<DaySpec> {
  return (
    fixedDayAt(tokens, i) ??
    readWeekday(tokens, i) ??
    readHoliday(tokens, i) ??
    readNthOfMonth(tokens, i) ??
    readCalendarDate(tokens, i) ??
    readPeriod(tokens, i) ??
    readMonthDay(tokens, i) ??
    namedMonth(
      tokens,
      i,
      skipOptional(tokens, i, ["in", "this", "next"]),
      "whole",
      through
    )
  );
}

function placeDay(phrase: Phrase, day: DaySpec, marker: Marker) {
  if (marker === "until" || marker === "through") {
    if (phrase.repeat) {
      phrase.repeat.until ??=
        marker === "through" &&
        day.type === "period" &&
        day.unit === "namedMonth" &&
        day.part === "whole"
          ? { ...day, part: "end" }
          : day;
    }
    return;
  }
  if (marker === "start" && (phrase.repeat || phrase.day)) {
    phrase.start ??= day;
    return;
  }
  if (!phrase.day || phrase.day.type === "endOfDay") {
    phrase.day = day;
    return;
  }
  // "next week tuesday": that weekday in that week.
  if (isWholeWeek(phrase.day) && day.type === "weekday") {
    phrase.day = { ...day, weeks: phrase.day.offset };
    return;
  }
  // A weekday followed by a more exact date ("monday, nov 9").
  if (
    phrase.day.type === "weekday" &&
    (day.type === "date" || day.type === "monthDay")
  ) {
    phrase.day = day;
    return;
  }
  phrase.unread = true;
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
  // "fri every 2 weeks": the weekday read first as every week.
  if (
    repeat.freq === current.freq &&
    repeat.interval > 1 &&
    current.interval === 1
  ) {
    current.interval = repeat.interval;
  }
  current.byMonthDay ??= repeat.byMonthDay;
  current.monthRule ??= repeat.monthRule;
}
