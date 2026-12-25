/**
 * Date phrases → dates: "tmrw 3", "every other mon starting nov 3",
 * "quarter to five", "9am PT".
 */
import type { Temporal } from "temporal-polyfill";
import type { Phrase, TimeSpec } from "./datetime/grammar";
import { parsePhrase } from "./datetime/grammar";
import { clockOf, resolvePhrase } from "./datetime/resolve";
import { tokenize } from "./datetime/tokens";

/**
 * The first occurrence of a date phrase (a repeat's first date), or null
 * when it names no date or time. `repeating` reads bare weekdays as a
 * schedule ("mon wed fri").
 */
export function resolveWhen(
  input: string | Phrase,
  {
    now,
    repeating = false,
    repeatCutoff,
  }: {
    now: Temporal.ZonedDateTime;
    repeating?: boolean;
    /** A per-occurrence deadline can expire an otherwise untimed occurrence. */
    repeatCutoff?: Temporal.PlainTime | null;
  }
) {
  return resolvePhrase(
    typeof input === "string" ? parsePhrase(tokenize(input), repeating) : input,
    now,
    repeatCutoff
  );
}

/** Whether a phrase gives only a time of day ("4pm", "17h", "half nine"). */
export function isClockOnly(phrase: Phrase): boolean {
  return (
    !!(phrase.time || phrase.part || phrase.noTime) &&
    !(phrase.day || phrase.repeat || phrase.start)
  );
}

export function readWhen(text: string) {
  const tokens = tokenize(text);
  return { text, tokens, phrase: parsePhrase(tokens) };
}

const BETWEEN_DIGITS = /(?<=\d)\s*[\s,;:]\s*(?=\d)/u;
const DIGIT_LAST = /\d$/u;

/**
 * The time typed into a time field ("310pm", "15:10", "3.10", "9"), or null.
 * It is read on every key, so "31" is already 3:10. `after` is the start
 * when an end is typed: from 8 PM, "9" is 9 PM.
 */
export function readTime(
  text: string,
  after?: Temporal.PlainTime
): Temporal.PlainTime | null {
  const typed = `at ${text.trim().replace(BETWEEN_DIGITS, ":")}`;
  let when = readWhen(typed);
  if ((!when.phrase.time || hasNumberLeft(when)) && DIGIT_LAST.test(typed)) {
    when = readWhen(`${typed}0`);
  }
  const { phrase } = when;
  if (
    !(phrase.time && isClockOnly(phrase)) ||
    phrase.end ||
    phrase.zone ||
    hasNumberLeft(when)
  ) {
    return null;
  }
  return after && !phrase.part
    ? after.add({ minutes: minutesUntil(phrase.time, after) })
    : clockOf(phrase.time, phrase.part);
}

/**
 * Whether a number was dropped: two that didn't join into one time
 * ("15:10pm", "9-30"). Only "10 to 5" and "5 past 3" use two.
 */
function hasNumberLeft({ phrase, tokens }: ReturnType<typeof readWhen>) {
  const numbers = tokens.filter(
    ({ kind }) => kind === "number" || kind === "time"
  );
  return numbers.length > (phrase.time?.minuteOffset ? 2 : 1);
}

/**
 * The day typed into a day field ("mar 18", "next fri", "in 3 days"), or null.
 * A date without a year is the first one since a month ago: "dec 20" is still
 * five days back on Dec 25, and "aug 3" is next year's.
 */
export function readDay(
  text: string,
  today: Temporal.PlainDate
): Temporal.PlainDate | null {
  const { phrase } = readWhen(text);
  const isDate = phrase.day?.type === "date";
  const when = resolveWhen(phrase, {
    now: today.subtract({ months: isDate ? 1 : 0 }).toZonedDateTime("UTC"),
  });
  // A month or a week is no day.
  return when &&
    phrase.day?.type !== "period" &&
    !(phrase.unread || phrase.repeat || when.time || when.lastDay)
    ? when.date
    : null;
}

/** "until 5" from `start`, in minutes: to the first such time after it. */
export function untilMinutes(text: string, start: Temporal.PlainTime) {
  const time = readWhen(text).phrase.time;
  return time ? minutesUntil(time, start) : null;
}

function minutesUntil(time: TimeSpec, start: Temporal.PlainTime) {
  // A bare "5" is whichever 5 comes next. Explicit clocks recur every 24 hours.
  const cycle = (time.meridiem === null ? 12 : 24) * 60;
  const end = clockOf(time, undefined);
  const minutes = start.until(end).total("minutes");
  return ((minutes % cycle) + cycle) % cycle || cycle;
}
