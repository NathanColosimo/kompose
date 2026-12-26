import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Label, Span } from "@kompose/task-parser/spans";
import { readWhen, resolveWhen } from "@kompose/task-parser/when";
import type { Temporal } from "temporal-polyfill";
import { isAllDayWords } from "./event-title-spans";

/** Asking words, not part of what the event is called. */
const REQUEST_PATTERN =
  /^(?:please|pls|plz|kindly|remind me(?: to)?|add(?: this)? to (?:my )?calendar|schedule|book|block(?: to)?|can you|i need to)$/iu;
/** A word that led into the date cut out after it: "Lunch on", "Call at". */
const LEADING_CUE_PATTERN =
  /(?:(?:^|\s)(?:at|on|from|starts?|starting|beginning|by|due|before|until|'?till?|'?til|through|thru|for|between|around|about|approx(?:imately)?|lasting|once|end|ending|ends)\b|\s*@)+\s*$/iu;
const EMPTY_BRACKETS_PATTERN = /\(\s*\)|\[\s*\]|\{\s*\}/gu;
const SPACE_BEFORE_PUNCTUATION_PATTERN = /\s+(?<mark>[,.;:!?)\]])/gu;
const OPEN_BRACKET_SPACE_PATTERN = /(?<bracket>[([{])\s+/gu;
/** Spaced, so a link's "://" stays. */
const REPEATED_SEPARATOR_PATTERN =
  /(?<mark>[-–—|,;•·>])(?:\s*[-–—|/,;:•·>])+|(?<spaced>[/:])(?:\s+[-–—|/,;:•·>])+/gu;
const SPACES_PATTERN = /\s+/gu;
const MERIDIEM_DOT_PATTERN = /[ap]\.m$/iu;
const LEADING_DIGIT_PATTERN = /^\d/u;
const UPPER_START_PATTERN = /^\p{Lu}/u;
const LOWER_START_PATTERN = /^\p{Ll}/u;
const LOWER_WORD_PATTERN = /^\p{Ll}[^\p{Lu}\s]*(?:\s|$)/u;
const START_EDGE_PATTERN = /^(?:[\s\-–—|/,;:&+@.•·>]|(?:and|or|then)\s)+/iu;
const END_EDGE_PATTERN =
  /(?:[\s\-–—|/,;:&+@•·>]|\s(?:and|or|then|for|at|by|from|until|till|starting|due|every|before|on))+$/iu;
const END_PUNCTUATION_PATTERN = /[\s\-–—|/,;:&+@•·>]+$/u;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;

/** A cut-out "8 a.m" takes its last dot, and a ".5h" its first. */
function withDots(span: Span, text: string): Span {
  const end =
    MERIDIEM_DOT_PATTERN.test(span.text) && text[span.end] === "."
      ? span.end + 1
      : span.end;
  const start =
    LEADING_DIGIT_PATTERN.test(span.text) &&
    text[span.start - 1] === "." &&
    !DIGIT_PATTERN.test(text[span.start - 2] ?? "")
      ? span.start - 1
      : span.start;
  return { ...span, end, start };
}

/**
 * The title as typed, with the spans labelled `dropped` taken out, and the
 * filler that asks or says "all day". Other filler ("OOO") stays.
 */
export function titleWithoutSpans(
  { text, spans }: ParsedTask,
  dropped: ReadonlySet<Label>,
  day: Temporal.PlainDate,
  timeZone: string
): string {
  const removed = spans.filter(
    (span) =>
      dropped.has(span.label) ||
      (span.label === "F" &&
        (REQUEST_PATTERN.test(span.text.trim()) || isAllDayWords(span.text)))
  );
  if (!removed.length) {
    return text.trim();
  }
  let title = "";
  let at = 0;
  for (const each of removed) {
    const span = withDots(each, text);
    if (span.start >= at) {
      title += text.slice(at, span.start).replace(LEADING_CUE_PATTERN, " ");
    }
    at = Math.max(at, span.end);
  }
  const rest = text.slice(at);
  // In "Friday plumber stopping by", the "by" leads into no date. A cue alone
  // after the date ("Dentist Friday at") may lead into one still being typed.
  const tidy = tidyTitle(
    title + rest,
    LETTER_OR_DIGIT_PATTERN.test(rest.replace(END_EDGE_PATTERN, ""))
      ? END_PUNCTUATION_PATTERN
      : END_EDGE_PATTERN
  );
  // A name can hide inside a single schedule span ("Lunch on Christmas Day").
  if (!tidy) {
    const whole = removed.find((span) => dropped.has(span.label));
    return whole ? titleInWhen(whole, day.toZonedDateTime(timeZone)) : "";
  }
  // "Wednesday all day training" is "Training", but "lunch fri" stays
  // "lunch", and "Friday iPhone repair" keeps its "iPhone".
  return UPPER_START_PATTERN.test(text.trimStart()) &&
    LOWER_WORD_PATTERN.test(tidy)
    ? tidy.replace(LOWER_START_PATTERN, (letter) => letter.toUpperCase())
    : tidy;
}

/** Spaces, brackets and joining words left where words were cut out. */
function tidyTitle(title: string, endPattern = END_EDGE_PATTERN) {
  let tidy = title
    .replace(EMPTY_BRACKETS_PATTERN, " ")
    .replace(SPACES_PATTERN, " ")
    .replace(SPACE_BEFORE_PUNCTUATION_PATTERN, "$<mark>")
    .replace(OPEN_BRACKET_SPACE_PATTERN, "$<bracket>")
    .replace(
      REPEATED_SEPARATOR_PATTERN,
      (_, mark: string | undefined, spaced: string | undefined) =>
        mark ?? spaced ?? ""
    );
  for (let previous = ""; previous !== tidy; ) {
    previous = tidy;
    tidy = tidy.replace(START_EDGE_PATTERN, "").replace(endPattern, "");
  }
  return tidy;
}

const SCHEDULE_CUE_PATTERN =
  /^(?:at|on|in|the|for|from|to|by|of|@|-|–|—|,|:|and)$/iu;
const DIGIT_PATTERN = /\d/u;
const WORD_PATTERN = /\S+/gu;
const MEAL_PATTERN = /^(?:breakfast|brunch|lunch|lunchtime|dinner|supper)$/iu;

/**
 * The title in a span the model read wholly as when: "Lunch" in
 * "[S:Lunch on Christmas Day]", the words before the date; else those after
 * it ("Christmas Day lunch"); else the words that change nothing about when,
 * "standup" in "[R:Daily standup 9am]".
 */
function titleInWhen(span: Span, now: Temporal.ZonedDateTime): string {
  const resolve = (text: string) => resolveWhen(text, { now });
  const full = resolve(span.text);
  const sameDay = (text: string) => {
    const read = resolve(text);
    return (
      String(read?.date) === String(full?.date) &&
      JSON.stringify(read?.recurrence) === JSON.stringify(full?.recurrence)
    );
  };
  // A meal names its own hour but is still the event's name.
  const saysWhen = (text: string) => {
    const { phrase } = readWhen(text);
    return (
      DIGIT_PATTERN.test(text) ||
      phrase.day ||
      phrase.repeat ||
      (phrase.time && !MEAL_PATTERN.test(text.trim()))
    );
  };
  const words = [...span.text.matchAll(WORD_PATTERN)];
  // Try the beginning first, then the end ("Christmas Day lunch").
  const breaks = words.slice(1).map((word) => word.index);
  const edgeTitle = (side: "before" | "after") => {
    let title = "";
    for (const index of side === "before" ? breaks : breaks.toReversed()) {
      const before = span.text.slice(0, index);
      const after = span.text.slice(index);
      const candidate = side === "before" ? before : after;
      if (saysWhen(candidate)) {
        break;
      }
      if (sameDay(side === "before" ? after : before)) {
        title = candidate;
      }
    }
    return tidyTitle(title);
  };
  const edge = edgeTitle("before") || edgeTitle("after");
  if (edge) {
    return edge;
  }
  const reading = JSON.stringify(full);
  return tidyTitle(
    words
      .filter((word) => {
        const rest = `${span.text.slice(0, word.index)}${span.text.slice(word.index + word[0].length)}`;
        return (
          !(
            SCHEDULE_CUE_PATTERN.test(word[0]) || DIGIT_PATTERN.test(word[0])
          ) && JSON.stringify(resolve(rest)) === reading
        );
      })
      .map((word) => word[0])
      .join(" ")
  );
}
