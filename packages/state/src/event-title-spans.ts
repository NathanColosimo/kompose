import { prepareSpans } from "@kompose/task-parser/fields";
import type { Label, Span } from "@kompose/task-parser/spans";
import { isClockOnly, readWhen, resolveWhen } from "@kompose/task-parser/when";
import type { Temporal } from "temporal-polyfill";

/**
 * What an event's title says that a task's doesn't need to: the model was
 * trained on tasks, so an event's title is read with these spans adjusted.
 */
export interface EventSpans {
  /** "all day", "full-day": the event takes the whole day. */
  allDay: boolean;
  /** With "all day" as filler, which the title leaves out. */
  spans: Span[];
  /** "Study until 5": when the event ends, from the slot's start. */
  until: Span | null;
}

const ALL_DAY = String.raw`\b(?:all[\s-]?day(?:\s+long)?|al+\s+day|all\s+dy|(?:the\s+)?(?:whole|full|entire)[\s-]day)\b`;
const ALL_DAY_PATTERN = new RegExp(ALL_DAY, "giu");
/** "1:1" is a meeting, not one o'clock. */
const ONE_ON_ONE_PATTERN = /\b1\s?(?::|-on-|on)\s?1\b/giu;
const BEFORE_ALL_DAY = new RegExp(
  String.raw`\b(?:\w+\s+(?:to|through)\s+)?\w+(?=\s+${ALL_DAY}\s*$)`,
  "giu"
);
const DAY_JOINER = /\s+(?:to|through)\s+/iu;
const ALL_DAY_WORDS_PATTERN = new RegExp(`^${ALL_DAY}$`, "iu");
/** The plural is a repeat ("Fridays"), though the model's tokens say "friday". */
const PLURAL_DAY_PATTERN = /(?:day|night|morning|evening|afternoon)s\b/iu;
const UNTIL_CUE_PATTERN =
  /(?:\buntil|\btill?|\bto|\bthrough|\bthru|\bend(?:s|ing)?(?:\s+at)?)\s*$/iu;
const UNTIL_WORD_PATTERN = /^(?:until|'?till?|'?til)\s/iu;
/** "until", "'til", "ends at", "ending @" right before a time. */
const UNTIL_BEFORE_PATTERN =
  /(?:^|[\s(])(?:until|'?till?|'?til|end(?:s|ing)?(?:\s*(?:at|@))?)\s*$/iu;
/** "Sat until 5pm", "2 ends at 3:30": a day or time, then when it ends. */
const TRAILING_UNTIL_PATTERN =
  /\s+(?:until|'?till?|'?til|end(?:s|ing)?(?:\s*(?:at|@))?)\s+(?<time>\S.*)$/iu;
/** "6 on Fri", "until 6 on Fri": the time first, then the day. */
const LEADING_TIME_PATTERN =
  /^(?<lead>(?:(?:until|'?till?|'?til)\s+)?(?:\d{1,2}(?::[0-5]\d)?\s*(?:[ap]\.?(?:m\.?)?)?|noon|midnight))\s+(?:on\s+)?(?<rest>[^\d\s].*)$/iu;
/** One time of day and nothing more: "5", "5:30pm", "5p", "noon". */
const ONE_TIME_PATTERN =
  /^(?:\d{1,2}(?::[0-5]\d)?\s*(?:[ap]\.?(?:m\.?)?)?|noon|midnight)$/iu;
const DASH_BEFORE = /[-–—]\s*$/u;
const RANGE_GAP_PATTERN = /^\s*(?:-|–|to)\s*$/iu;
const TRAILING_HOUR_PATTERN = /(?<=^|\s)\d{1,2}(?::[0-5]\d)?$/u;
/** "Room 2 - 4pm" is room 2 at 4pm. */
const TITLE_NUMBER_WORD_PATTERN =
  /(?:^|\s)(?:room|rm|suite|gate|floor|level|table|court|field|lane|bay|unit|apt|building|bldg|section|chapter|ch|part|phase|round|week|day|session|lesson|step|episode|ep|season|book|vol|version|no|number|grade|class|period|hole|lap|game|team|group|#)\s*$/iu;

/**
 * "Prep 2 - 4pm": the model leaves the first hour in the title and reads the
 * second as a deadline. Both are the start, as a range.
 */
function withHourRanges(spans: Span[], text: string): Span[] {
  const result: Span[] = [];
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index];
    const next = spans[index + 1];
    if (!span) {
      continue;
    }
    const hour =
      span.label === "T" ? span.text.match(TRAILING_HOUR_PATTERN) : null;
    const numbered =
      hour && TITLE_NUMBER_WORD_PATTERN.test(span.text.slice(0, hour.index));
    if (
      !(
        hour &&
        !numbered &&
        next?.label === "U" &&
        RANGE_GAP_PATTERN.test(text.slice(span.end, next.start)) &&
        isClockOnly(readWhen(next.text).phrase)
      )
    ) {
      result.push(span);
      continue;
    }
    const from = span.start + (hour.index ?? 0);
    const title = span.text.slice(0, hour.index).trimEnd();
    if (title) {
      result.push({ ...span, end: span.start + title.length, text: title });
    }
    result.push({
      end: next.end,
      label: "S",
      start: from,
      text: text.slice(from, next.end),
    });
    index += 1;
  }
  return result;
}

const EVENING_MEAL_PATTERN =
  /\b(?:dinner|supper|drinks|happy hour|nightcap|date night)\b/iu;
/** A clock with no am or pm after it: "8", "8:30". */
const BARE_CLOCK_PATTERN =
  /\b\d{1,2}(?::[0-5]\d)?\b(?!\s*(?:[ap]\.?m?\b|[:/]))/giu;

const AT_CUE_PATTERN = /(?:^|\s)(?:at|@)\s*$/iu;

/**
 * "fri at 8", "8-10": a meal's bare 8 to 11 as "pm", so it resolves in the
 * evening, on today when that's still ahead. "tonight at 8" says its own.
 */
function inTheEvening(span: Span, text: string): Span {
  if (span.label !== "S" && span.label !== "R") {
    return span;
  }
  // "at [8 on dec 19]": the model can leave the clock's cue out.
  const cue = AT_CUE_PATTERN.test(text.slice(0, span.start)) ? "at " : "";
  const { end, part: dayPart, time } = readWhen(cue + span.text).phrase;
  if (
    time?.meridiem !== null ||
    end?.meridiem ||
    dayPart ||
    time.hour < 8 ||
    time.hour > 11
  ) {
    return span;
  }
  // On the start's clock, so a range ends after it: "9-1" is 9pm to 1am.
  for (const match of span.text.matchAll(BARE_CLOCK_PATTERN)) {
    const at = match.index + match[0].length;
    const evening = `${span.text.slice(0, at)}pm${span.text.slice(at)}`;
    const read = readWhen(cue + evening).phrase.time;
    if (
      read?.meridiem === "pm" &&
      read.hour === time.hour &&
      read.minute === time.minute
    ) {
      return { ...span, text: evening };
    }
  }
  return span;
}

/** A part of `span`, from `start` to `end` in the text, as `label`. */
function part(span: Span, start: number, end: number, label = span.label) {
  return {
    end,
    label,
    start,
    text: span.text.slice(start - span.start, end - span.start),
  };
}

/**
 * A span with its own end in it: "[S:Sat until 5pm]", "till [U:6 on Fri]".
 * "[S:10 til 12]" is a range, as the 10 alone would be the 10th.
 */
function splitUntil(
  spans: Span[],
  text: string
): { spans: Span[]; until: Span | null } {
  for (const [index, span] of spans.entries()) {
    if (span.label !== "S" && span.label !== "U") {
      continue;
    }
    const trailing = TRAILING_UNTIL_PATTERN.exec(span.text);
    const time = trailing?.groups?.time ?? "";
    if (trailing && ONE_TIME_PATTERN.test(time)) {
      const from = span.text.slice(0, trailing.index);
      if (ONE_TIME_PATTERN.test(from)) {
        return {
          spans: spans.toSpliced(index, 1, {
            ...span,
            text: `${from} - ${time}`,
          }),
          until: null,
        };
      }
      return {
        spans: spans.toSpliced(
          index,
          1,
          part(span, span.start, span.start + from.length, "S")
        ),
        until: part(span, span.end - time.length, span.end, "S"),
      };
    }
    const { lead, rest } = LEADING_TIME_PATTERN.exec(span.text)?.groups ?? {};
    const ends =
      UNTIL_WORD_PATTERN.test(span.text) ||
      UNTIL_BEFORE_PATTERN.test(text.slice(0, span.start));
    if (lead && rest && ends) {
      const timeEnd = span.start + lead.length;
      const restStart = span.end - rest.length;
      return {
        spans: spans.toSpliced(index, 1, part(span, restStart, span.end, "S")),
        until: part(span, span.start, timeEnd, "S"),
      };
    }
  }
  return { spans, until: null };
}

/** "24/7", and "3.12" in "Python 3.12 workshop", which a time reads as 3:12. */
const LITERAL_NUMBER_PATTERN = /^(?:24\/7|\d+\.\d+)$/u;
/** "Lunch" in "[S:Lunch on Friday at 2pm]", where "lunch" alone is noon. */
const MEAL_LEAD_PATTERN =
  /^(?<meal>breakfast|brunch|lunch|dinner|supper)\b\s*(?<rest>\S.*)$/iu;

const RELATIVE_TO_EVENT = /^(?:before|after)\s/iu;
const EXAM_SUBJECT =
  /^(?:prep|math|exam|practice|tutoring|test|registration)\b/iu;
const EDITION_YEAR = /^20\d{2}(?=\s+(?:at|@)\s|$)/iu;

function isTitleText(
  span: Span,
  previous: Span | undefined,
  next: Span | undefined,
  text: string
) {
  // SAT names the exam in "SAT prep". Lowercase "sat" can still set a day.
  if (span.text === "SAT" && next?.label === "T") {
    return (
      EXAM_SUBJECT.test(next.text) && !text.slice(span.end, next.start).trim()
    );
  }
  // "Walk after dinner at 8": preserve the context when only the following
  // span supplies the clock. The cue "at" is removed with that clock.
  if (next?.label === "S" && RELATIVE_TO_EVENT.test(span.text)) {
    const { phrase } = readWhen(span.text);
    return !(phrase.day || phrase.part || phrase.time || phrase.repeat);
  }
  return (
    LITERAL_NUMBER_PATTERN.test(span.text) &&
    (span.text === "24/7" || (previous?.label === "T" && next?.label === "T"))
  );
}

/** Words the model read as when that are the event's name. */
function withTitleWords(spans: Span[], text: string): Span[] {
  return spans.flatMap((span, index) => {
    if (span.label !== "S" && span.label !== "U") {
      return [span];
    }
    if (isTitleText(span, spans[index - 1], spans[index + 1], text)) {
      return [{ ...span, label: "T" as const }];
    }
    // A year alone sets no day ("2027 strategy workshop"). Keep it even
    // when the model includes the following clock ("Just Dance 2026 at 4pm").
    const year = EDITION_YEAR.exec(span.text);
    if (year && !AT_CUE_PATTERN.test(text.slice(0, span.start))) {
      const end = span.start + year[0].length;
      const title = part(span, span.start, end, "T");
      return span.end === end
        ? [title]
        : [title, part(span, end + 1, span.end)];
    }
    const { meal, rest } = MEAL_LEAD_PATTERN.exec(span.text)?.groups ?? {};
    if (!(meal && rest && readWhen(rest).phrase.time)) {
      return [span];
    }
    return [
      part(span, span.start, span.start + meal.length, "T"),
      part(span, span.end - rest.length, span.end),
    ];
  });
}

/**
 * When the event ends, from the words before a time: "until [S:5]", "[S:until
 * 5]", "starts at 2pm, ends at [U:4pm]", "[S:Sat until 5pm]". With no start
 * left, a deadline is when it happens ("sync - fri 2pm"), except one after a
 * range word, which is the end ("Study to [U:5]"). A deadline beside a
 * repeat is where the repeat ends, so a repeat leaves all of them be.
 */
function withUntil(
  original: Span[],
  text: string
): { spans: Span[]; until: Span | null } {
  if (original.some(({ label }) => label === "R")) {
    return { spans: original, until: null };
  }
  let spans = original;
  let until =
    spans.find(
      (span) =>
        (span.label === "S" || span.label === "U") &&
        ((UNTIL_WORD_PATTERN.test(span.text) &&
          isClockOnly(readWhen(span.text).phrase)) ||
          (ONE_TIME_PATTERN.test(span.text) &&
            UNTIL_BEFORE_PATTERN.test(text.slice(0, span.start))))
    ) ?? null;
  if (until) {
    spans = spans.filter((span) => span !== until);
  } else {
    ({ spans, until } = splitUntil(spans, text));
  }
  const start = spans.find(({ label }) => label === "S");
  if (start) {
    // "12/14 - Dr. Chen - 2 PM": the day and clock straddle the title.
    const last = spans.at(-1);
    if (
      last?.label === "U" &&
      ONE_TIME_PATTERN.test(last.text) &&
      DASH_BEFORE.test(text.slice(0, last.start)) &&
      !readWhen(start.text).phrase.time
    ) {
      spans = spans.with(-1, { ...last, label: "S" });
    }
    return { spans, until };
  }
  const dues = spans.filter(({ label }) => label === "U");
  const [due] = dues;
  if (
    !until &&
    dues.length === 1 &&
    due &&
    isClockOnly(readWhen(due.text).phrase) &&
    UNTIL_CUE_PATTERN.test(text.slice(0, due.start))
  ) {
    return { spans: spans.filter((span) => span !== due), until: due };
  }
  return { spans: relabel(spans, "U", "S"), until };
}

/** `span` without the text from `start` to `end`, as the pieces either side. */
function without(span: Span, start: number, end: number): Span[] {
  if (end <= span.start || start >= span.end) {
    return [span];
  }
  const piece = (from: number, to: number): Span[] => {
    const raw = span.text.slice(from - span.start, to - span.start);
    const text = raw.trim();
    if (!text) {
      return [];
    }
    const lead = raw.length - raw.trimStart().length;
    return [
      { ...span, end: from + lead + text.length, start: from + lead, text },
    ];
  };
  return [
    ...piece(span.start, Math.max(span.start, start)),
    ...piece(Math.min(span.end, end), span.end),
  ];
}

function relabel(spans: Span[], from: Label, to: Label): Span[] {
  return spans.map((span) =>
    span.label === from ? { ...span, label: to } : span
  );
}

function withOneOffDays(spans: Span[]) {
  const repeats = spans.filter(({ label }) => label === "R");
  if (!repeats.length) {
    return spans;
  }
  const text = repeats.map((span) => span.text).join(" ");
  const { phrase } = readWhen(text);
  if (phrase.repeat || PLURAL_DAY_PATTERN.test(text)) {
    return spans;
  }
  // Join a split schedule ("[R:once] [S:a day at noon]"). A repeat
  // with no usable schedule ("twice a year") stays in the title.
  return phrase.day ||
    phrase.time ||
    phrase.part ||
    spans.some(({ label }) => label === "S")
    ? relabel(spans, "R", "S")
    : spans;
}

/** Whether `text` is all-day words and nothing else. */
export function isAllDayWords(text: string) {
  return ALL_DAY_WORDS_PATTERN.test(text.trim());
}

/**
 * The spans of an event's title, adjusted for what an event means:
 * - "all day" anywhere makes it all day.
 * - "1:1" is part of the title, never a time.
 * - A day the model read as a repeat with no repeat word is a one-off
 *   ("all day Monday", "BBQ sunday").
 * - With no start, a deadline is when it happens ("sync - fri 2pm",
 *   "Dinner before the show sat 7"), except a time after "until", which is
 *   when it ends ("Study until 5").
 * - Dinner (or drinks) at a bare 8 to 11 is in the evening.
 */
export function eventSpans(original: Span[], text: string): EventSpans {
  let spans = prepareSpans(original, text);
  const relabelMatches = (pattern: RegExp, label: Label) => {
    let found = false;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      // "example.com/all-day" is a link's, not the event's.
      if (
        spans.some(
          (span) => span.label === "L" && span.start < end && start < span.end
        )
      ) {
        continue;
      }
      found = true;
      spans = [
        ...spans.flatMap((span) => without(span, start, end)),
        { end, label, start, text: match[0] },
      ].sort((a, b) => a.start - b.start);
    }
    return found;
  };
  relabelMatches(ONE_ON_ONE_PATTERN, "T");
  const allDay = relabelMatches(ALL_DAY_PATTERN, "F");
  // "Warehouse closed Friday to Sunday all day" can be one title span.
  if (allDay && spans.every(({ label }) => label === "T" || label === "F")) {
    const [days] = text.match(BEFORE_ALL_DAY) ?? [];
    if (
      days
        ?.split(DAY_JOINER)
        .every((day) => readWhen(day).phrase.day?.type === "weekday")
    ) {
      relabelMatches(BEFORE_ALL_DAY, "S");
    }
  }
  spans = withTitleWords(spans, text);

  // "Focus till 5": a number after the title is the title's ("Chapter 5")
  // for a task, but after "until" it's when the event ends.
  spans = spans.map((span) =>
    span.label === "T" &&
    ONE_TIME_PATTERN.test(span.text) &&
    UNTIL_BEFORE_PATTERN.test(text.slice(0, span.start)) &&
    original.some((read) => read.start === span.start && read.label !== "T")
      ? { ...span, label: "S" as const }
      : span
  );

  spans = withOneOffDays(spans);

  spans = withHourRanges(spans, text);
  const ending = withUntil(spans, text);
  spans = ending.spans;

  if (EVENING_MEAL_PATTERN.test(text)) {
    spans = spans.map((span) => inTheEvening(span, text));
  }
  return { allDay, spans, until: ending.until };
}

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
const EDGE_PATTERN =
  /^(?:[\s\-–—|/,;:&+@.•·>]|(?:and|or|then)\s)+|(?:[\s\-–—|/,;:&+@•·>]|\s(?:and|or|then|for|at|by|from|until|till|starting|due|every|before|on))+$/giu;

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
  text: string,
  spans: Span[],
  dropped: ReadonlySet<Label>
): string {
  const removed = spans
    .filter(
      (span) =>
        dropped.has(span.label) ||
        (span.label === "F" &&
          (REQUEST_PATTERN.test(span.text.trim()) || isAllDayWords(span.text)))
    )
    .sort((a, b) => a.start - b.start);
  if (!removed.length) {
    return text.trim();
  }
  let title = "";
  let at = 0;
  for (const span of removed.map((each) => withDots(each, text))) {
    if (span.start >= at) {
      title += text.slice(at, span.start).replace(LEADING_CUE_PATTERN, " ");
    }
    at = Math.max(at, span.end);
  }
  title += text.slice(at);
  const tidy = tidyTitle(title);
  // "Wednesday all day training" is "Training", but "lunch fri" stays
  // "lunch", and "Friday iPhone repair" keeps its "iPhone".
  return UPPER_START_PATTERN.test(text.trimStart()) &&
    LOWER_WORD_PATTERN.test(tidy)
    ? tidy.replace(LOWER_START_PATTERN, (letter) => letter.toUpperCase())
    : tidy;
}

/** Spaces, brackets and joining words left where words were cut out. */
function tidyTitle(title: string) {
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
    tidy = tidy.replace(EDGE_PATTERN, "");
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
export function titleInWhen(span: Span, now: Temporal.ZonedDateTime): string {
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
  let lead = "";
  for (const word of words.slice(1)) {
    const before = span.text.slice(0, word.index);
    if (saysWhen(before)) {
      break;
    }
    if (sameDay(span.text.slice(word.index))) {
      lead = before;
    }
  }
  if (tidyTitle(lead)) {
    return tidyTitle(lead);
  }
  // "Christmas Day lunch": the words after the date.
  let tail = "";
  for (const word of words.slice(1).toReversed()) {
    const after = span.text.slice(word.index);
    if (saysWhen(after)) {
      break;
    }
    if (sameDay(span.text.slice(0, word.index))) {
      tail = after;
    }
  }
  if (tidyTitle(tail)) {
    return tidyTitle(tail);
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
