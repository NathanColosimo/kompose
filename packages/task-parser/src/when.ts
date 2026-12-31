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
  let phrase = readClock(typed);
  if (!phrase && DIGIT_LAST.test(typed)) {
    phrase = readClock(`${typed}0`);
  }
  if (
    !(phrase?.time && isClockOnly(phrase)) ||
    phrase.end ||
    phrase.zone ||
    phrase.unread
  ) {
    return null;
  }
  return after && !phrase.part
    ? after.add({ minutes: minutesUntil(phrase.time, after) })
    : clockOf(phrase.time, phrase.part);
}

function readClock(text: string) {
  const { phrase, tokens } = readWhen(text);
  if (!phrase.time) {
    return null;
  }
  // Reject dropped numbers ("15:10pm", "9-30"). A minute offset can use
  // two numbers, as in "10 to 5" or "5 past 3".
  const numbers = tokens.filter(
    ({ kind }) => kind === "number" || kind === "time"
  );
  return numbers.length > (phrase.time.minuteOffset ? 2 : 1) ? null : phrase;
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
