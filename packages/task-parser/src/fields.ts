import type { Temporal } from "temporal-polyfill";
import {
  hasWeekdayList,
  isElapsedOffset,
  parsePhrase,
} from "./datetime/grammar";
import { crossesMidnight } from "./datetime/resolve";
import {
  APPROXIMATE_CLOCK_CUE,
  CLOCK_CUE,
  inheritMeridiem,
  OFFSET_LEAD,
  OFFSET_SUFFIX,
  tokenize,
} from "./datetime/tokens";
import { parseDuration } from "./duration";
import type { Encoded } from "./model/features";
import type { TaskRecurrence } from "./recurrence";
import type { Label, Span } from "./spans";
import { isClockOnly, readWhen, resolveWhen } from "./when";

export interface TaskFields {
  /**
   * The start takes whole days: "all day", or a range of days ("dec 19-21")
   * that's due on its last. An event's, not a task's.
   */
  allDay: boolean;
  description: string | null;
  dueDate: Temporal.PlainDate | null;
  durationMinutes: number | null;
  links: string[];
  recurrence: TaskRecurrence | null;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
  title: string;
}

const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//iu;
const TRAILING_PUNCTUATION_PATTERN = /[.,;:!?)]+$/u;

/** What may sit between two pieces of one field and stay in it. */
const JOINER_PATTERN =
  /^(?:\s*[,;:.&+/\u2013\u2014-]+\s*|\s+(?:and|then|&|\+)\s+)$/iu;
/**
 * Punctuation and linking words left dangling where a date or duration was
 * cut out ("stretch for [10 minutes]"). "in"/"on" stay: they're often part
 * of the verb ("check in", "follow up on").
 */
const TRAILING_JOINER_PATTERN =
  /(?:[\s,;:&+/\u2013\u2014-]|\s(?:for|at|by|from|until|till|starting|due|every|before|and|or)\b)+$/iu;

// Before more title text, remove only detached cues. A final "++" or
// a URL's trailing dash still belongs to the preceding word.
const TRAILING_CUE = new RegExp(
  String.raw`(?=\s)${TRAILING_JOINER_PATTERN.source}`,
  TRAILING_JOINER_PATTERN.flags
);

/** "to" left over from "remind me to …" when the filler span stops early. */
const LEADING_TO_PATTERN = /^to\s+(?!do\b)(?=\S+\s+\S)/iu;
const CORRECTION_PATTERN =
  /\b(?:actually|make (?:it|that)|no (?:wait|sorry)|instead|i mean|scratch that|change (?:it|that) to)\b/iu;
const WHEN_JOINER_PATTERN = new RegExp(
  `^\\s*(?:,\\s*)?(?:(?:at|${APPROXIMATE_CLOCK_CUE})\\s+)?$`,
  "iu"
);
const SPOKEN_SEPARATOR_PATTERN = /^\s+(?:dash|comma|new line)\s+$/iu;
const OFFSET_LEAD_PATTERN = new RegExp(`^(?:${OFFSET_LEAD})$`, "iu");
const DOTTED_PAIR_PATTERN = /^\d{1,2}\.\d{2}(?:\.|\s|$)/u;
const DOTTED_CUE_PATTERN = new RegExp(
  `(?:^|\\s)(?<cue>${CLOCK_CUE}|on)\\s+$`,
  "iu"
);
const RANGE_CUE_PATTERN = /(?:^|\s)(?<cue>from|between)\s+$/iu;
const RANGE_JOINER_PATTERN = /^\s*(?:to|until|till|through|[-–—])\s*$/iu;
const HOUR_DASH_RANGE = /^\d{2}[-–—]\d{2}$/u;
const START_DATE_HEADING = /^\s*[-–—]\s+\S/u;
const BETWEEN_PATTERN = /(?:^| )between /iu;
const BETWEEN_CUE_PATTERN = /(?:^|\s)between\s+$/iu;
const AND_PATTERN = /\sand\s/iu;
const AT_CUE_PATTERN = /(?:^|\s)(?:at|@)\s*$/iu;
const HOUR_ON_PATTERN = /^\d{1,2}(?::[0-5]\d)?\s+on\s/iu;

/** Restore a cue that sits just outside the labelled schedule. */
function withScheduleContext(span: Span, text: string) {
  const phrase = span.text.trim();
  const prefix = text.slice(0, span.start);
  // "between [12 and 1:30]": without its cue, "and" lists two times.
  if (BETWEEN_CUE_PATTERN.test(prefix) && AND_PATTERN.test(phrase)) {
    return `between ${phrase}`;
  }
  // "at [3 on dec 19]": without its cue, 3 is just a number. Not when the
  // cue would make a clock of a range's last day ("at 8 on dec 19-20").
  if (
    HOUR_ON_PATTERN.test(phrase) &&
    AT_CUE_PATTERN.test(prefix) &&
    !readWhen(phrase).phrase.lastDay
  ) {
    return `at ${phrase}`;
  }
  const dotted = DOTTED_PAIR_PATTERN.test(phrase);
  if (!(dotted || HOUR_DASH_RANGE.test(phrase))) {
    return phrase;
  }
  const cue = (dotted ? DOTTED_CUE_PATTERN : RANGE_CUE_PATTERN).exec(prefix)
    ?.groups?.cue;
  if (cue) {
    return `${cue} ${phrase}`;
  }
  if (
    dotted &&
    !prefix.trim() &&
    START_DATE_HEADING.test(text.slice(span.end))
  ) {
    return `on ${phrase}`;
  }
  return phrase;
}

/** A new clock corrects the earlier one, except inside a time range. */
function scheduleJoiner(
  gap: string,
  previous: SchedulePiece,
  piece: SchedulePiece,
  now: Temporal.ZonedDateTime
) {
  const range =
    RANGE_JOINER_PATTERN.test(gap) ||
    (BETWEEN_PATTERN.test(previous.text) && gap.trim().toLowerCase() === "and");
  const spoken =
    SPOKEN_SEPARATOR_PATTERN.test(gap) &&
    OFFSET_LEAD_PATTERN.test(previous.text);
  const plainJoin = WHEN_JOINER_PATTERN.test(gap) ? gap : null;
  if (!(range || spoken || plainJoin !== null)) {
    return null;
  }
  if (isClockOnly(piece.phrase)) {
    const before = previous.phrase;
    if (range && before.time) {
      return gap;
    }
    if (resolveWhen(before, { now })?.time) {
      return null;
    }
  }
  return spoken ? "" : plainJoin;
}

interface Schedule {
  first?: Span;
  pieces: SchedulePiece[];
}

type SchedulePiece = ReturnType<typeof readWhen>;
const EMPTY_SCHEDULE = readWhen("");

/** Across separate expressions, keep the first date and the last clock. */
function selectSchedule(
  { first, pieces }: Schedule,
  correction: number
): SchedulePiece & { clock?: SchedulePiece; day?: SchedulePiece } {
  if (pieces.length <= 1) {
    return pieces[0] ?? EMPTY_SCHEDULE;
  }
  const isDay = (piece: SchedulePiece) => !isClockOnly(piece.phrase);
  const day =
    correction > (first?.start ?? 0)
      ? pieces.findLast(isDay)
      : pieces.find(isDay);
  const clock = pieces.findLast((piece) => isClockOnly(piece.phrase));
  if (day && clock) {
    const text = `${day.text} ${clock.text}`;
    return { ...readWhen(text), clock, day };
  }
  return day ?? clock ?? EMPTY_SCHEDULE;
}

/** A later clock replaces the time on an earlier named day. */
function resolvePieces(
  { text, phrase, day, clock }: ReturnType<typeof selectSchedule>,
  now: Temporal.ZonedDateTime
) {
  if (!(day && clock)) {
    return text ? resolveWhen(phrase, { now }) : null;
  }
  const date = resolveWhen(day.phrase, { now });
  const time = inheritMeridiem(clock.text, day.text);
  if (!date?.time) {
    // Read together so a zone in the clock can move the day.
    const combined = time === clock.text ? phrase : `${day.text} ${time}`;
    return resolveWhen(combined, { now }) ?? date;
  }
  const later = resolveWhen(time === clock.text ? clock.phrase : time, {
    now: date.date.toZonedDateTime({ timeZone: now.timeZoneId }),
  });
  return later?.time ? { ...date, end: later.end, time: later.time } : date;
}

function sentence(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function toLink(text: string) {
  const trimmed = text.replace(TRAILING_PUNCTUATION_PATTERN, "");
  return SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const VERSION_LEAD =
  /\b(?:v|(?:version|release|build|chapter|section|episode|(?:install|upgrade|downgrade) +[\w-]+)\s*)$/iu;
const PLACE_NUMBER_LEAD =
  /\b(?:aisle|room|rm|gate|platform|track|bay|dock|door|lane|row|seat|table|unit|apt|suite|floor|level|lot|bin|shelf|slot|locker|page|pg|step|item|question|problem|lesson|module|exit|pier|court|hole|stall|booth)\s*$/iu;
const TITLE_NUMBER = /^\d+(?:\.\d+)*(?=\s|$)/u;
const TITLE_ACRONYM = /^(?:UM|AM)$/u;

/** A title word or number the model included in its next span. */
function titlePrefix(span: Span, next: Span | undefined, text: string) {
  if (span.label === "F") {
    return next?.label === "T" && TITLE_ACRONYM.test(span.text) && span.text;
  }
  if (span.label !== "S" && span.label !== "U") {
    return;
  }
  const number = TITLE_NUMBER.exec(span.text)?.[0];
  if (!number) {
    return;
  }
  const before = text.slice(0, span.start);
  if (PLACE_NUMBER_LEAD.test(before)) {
    return !number.includes(".") && number;
  }
  return (
    span.label === "S" &&
    number.includes(".") &&
    VERSION_LEAD.test(before) &&
    number
  );
}

const BARE_NUMBER = /^\d{1,2}$/u;
const ONLY_SPACE = /^\s*$/u;

function saysWhen(span: Span | undefined) {
  return (
    span?.label === "S" ||
    span?.label === "U" ||
    span?.label === "M" ||
    span?.label === "R"
  );
}

/**
 * A number alone straight after the title's words is one of them ("Buy
 * stamps 3", "Order 30"), not a clock or a length. It takes a cue between
 * the two ("at 3", "by 5", "for 30", "b4 4") or something beside it that
 * says when ("tmrw 3", "9 15m") to be read as one. Four digits can be a
 * clock by themselves ("1530").
 */
function isTitleNumber(spans: Span[], index: number, text: string) {
  const span = spans[index];
  const previous = spans[index - 1];
  return (
    saysWhen(span) &&
    span?.label !== "R" &&
    BARE_NUMBER.test(span?.text.trim() ?? "") &&
    (!previous || previous.label === "T") &&
    ONLY_SPACE.test(text.slice(previous?.end ?? 0, span?.start)) &&
    !saysWhen(spans[index + 1])
  );
}

/** "Fridays", "tuesday nights": the tokenizer reads some plurals as one day. */
const PLURAL_DAY_PATTERN = /(?:day|night|morning|evening|afternoon)s\b/iu;

/** The model marked a repeat but the words may name a single time or range. */
export function oneOffRepeat(spans: Span[]) {
  const text = spans
    .filter(({ label }) => label === "R")
    .map((span) => span.text)
    .join(" ");
  if (!text || PLURAL_DAY_PATTERN.test(text)) {
    return null;
  }
  const when = readWhen(text);
  return when.phrase.repeat ? null : when;
}

/**
 * Repeat spans that name one stretch of time and no repeat ("10:30pm til
 * 1am fri", "fri 6pm through sun 6pm") are a start: the model reads some
 * ranges across midnight or days as repeats.
 */
function onceNotRepeat(spans: Span[]) {
  const when = oneOffRepeat(spans);
  const day = when?.phrase.day;
  if (!day) {
    return spans;
  }
  const { phrase, tokens } = when;
  const { lastDay } = phrase;
  // "fri 7am through dec 18" still repeats until the 18th.
  const stretch = lastDay
    ? lastDay.type === day.type
    : crossesMidnight(phrase) && !hasWeekdayList(tokens);
  return stretch
    ? spans.map(
        (span): Span => (span.label === "R" ? { ...span, label: "S" } : span)
      )
    : spans;
}

// Not "—": "tomorrow at 10 — eow" sets a deadline apart.
const RANGE_GAP_PATTERN = /^\s*(?:[-–]|to|through|thru|till|til|until)\s*$/iu;

/** Whether `text` reads as one stretch of time, not a list or a repeat. */
function isOneStretch(text: string, label: "S" | "U") {
  const { phrase } = readWhen(text);
  return (
    !phrase.repeat && Boolean(phrase.end || (label === "U" && phrase.lastDay))
  );
}

/**
 * "[S:fri 6pm] - [U:sun 6pm]": a start and a deadline joined only by a range
 * word are one range, so its end keeps its time. The second half may
 * also be another start ("[S:7am] — [S:8am tomorrow]").
 */
function joinRanges(spans: Span[], text: string) {
  const joined: Span[] = [];
  for (const span of spans) {
    const previous = joined.at(-1);
    const gap = previous && text.slice(previous.end, span.start);
    const range = previous && text.slice(previous.start, span.end);
    if (
      previous?.label === "S" &&
      gap !== undefined &&
      ((span.label === "U" && RANGE_GAP_PATTERN.test(gap)) ||
        (span.label === "S" && RANGE_JOINER_PATTERN.test(gap))) &&
      range &&
      isOneStretch(range, span.label)
    ) {
      joined[joined.length - 1] = {
        end: span.end,
        label: "S",
        start: previous.start,
        text: range,
      };
    } else {
      joined.push(span);
    }
  }
  return joined;
}

/**
 * The model's spans as the fields read them: ranges joined, a number that
 * is the title's put back in it, a stretch the model read as a repeat made
 * a start.
 */
export function prepareSpans(original: Span[], text: string) {
  // Both the model and the markup reader already return spans in text order.
  const ordered = original.some(
    (span, i) => span.start < (original[i - 1]?.start ?? 0)
  )
    ? original.toSorted((a, b) => a.start - b.start)
    : original;
  // joinRanges owns the array. Replacing a span here leaves the model output intact.
  const spans = joinRanges(onceNotRepeat(ordered), text);
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    if (span && isTitleNumber(spans, i, text)) {
      spans[i] = { ...span, label: "T" };
      continue;
    }
    if (!span || spans[i - 1]?.label !== "T") {
      continue;
    }
    const prefix = titlePrefix(span, spans[i + 1], text);
    if (!prefix) {
      continue;
    }
    spans[i] = {
      start: span.start,
      end: span.start + prefix.length,
      label: "T",
      text: prefix,
    };
    const rest = span.text.slice(prefix.length).trimStart();
    if (rest) {
      i += 1;
      spans.splice(i, 0, {
        ...span,
        start: span.end - rest.length,
        text: rest,
      });
    }
  }
  return spans;
}

const ELAPSED_LEAD_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${OFFSET_LEAD})\\s+$`,
  "iu"
);
const ELAPSED_SUFFIX_PATTERN = new RegExp(`^\\s+(?:${OFFSET_SUFFIX})\\b`, "iu");
const ELAPSED_CUE = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${OFFSET_LEAD}|later|from)(?![\\p{L}\\p{M}])`,
  "iu"
);
const ELAPSED_JOINER = /^\s*(?:(?:to|and|of)\s+|[-–—]\s*)?$/iu;
/** Join labelled schedule pieces, with an optional adjacent offset cue. */
function collectOffset(
  spans: Span[],
  index: number,
  text: string,
  hasStartSpan: boolean
) {
  const first = spans[index];
  if (!first || (first.label !== "S" && first.label !== "M")) {
    return null;
  }
  const lead = ELAPSED_LEAD_PATTERN.exec(text.slice(0, first.start))?.[0] ?? "";
  let previous = first;
  let includesStart = false;
  let matched: { lastIndex: number; span: Span } | null = null;
  for (let at = index; at < spans.length; at += 1) {
    const last = spans[at];
    if (
      !last ||
      (last.label !== "S" && last.label !== "M" && last.label !== "R") ||
      (at > index && !ELAPSED_JOINER.test(text.slice(previous.end, last.start)))
    ) {
      break;
    }
    const tail = ELAPSED_SUFFIX_PATTERN.exec(text.slice(last.end))?.[0] ?? "";
    const amount = text.slice(first.start, last.end);
    const phrase = `${lead}${amount}${tail}`;
    includesStart ||= last.label === "S";
    // A separate start keeps "in [M:35 min] at [S:6pm]" a duration.
    // An intact start span already goes through the date reader below.
    if (
      (first.label !== "S" || phrase !== first.text) &&
      (includesStart || !hasStartSpan) &&
      isElapsedOffset(tokenize(phrase))
    ) {
      matched = {
        lastIndex: at,
        span: { end: last.end, label: "S", start: first.start, text: phrase },
      };
    }
    previous = last;
  }
  return matched;
}

function appendSchedule(
  schedule: Schedule,
  span: Span,
  previous: Span | undefined,
  now: Temporal.ZonedDateTime,
  text: string
) {
  schedule.first ??= span;
  const last = schedule.pieces.at(-1);
  const raw = span.text.trim();
  const context = withScheduleContext(span, text);
  let piece = readWhen(context);
  if (last && previous?.label === span.label) {
    const joiner = scheduleJoiner(
      text.slice(previous.end, span.start),
      last,
      context === raw ? piece : readWhen(raw),
      now
    );
    if (joiner !== null) {
      schedule.pieces.pop();
      piece = readWhen(`${last.text} ${joiner} ${raw}`);
    }
  }
  schedule.pieces.push(piece);
}

function proseJoiner(
  span: Span,
  previous: Span | undefined,
  text: string,
  cutoff: number
) {
  if (!previous || previous.end === span.start) {
    // Adjacent fields can leave the next title word far from its prefix.
    const afterNote = previous?.label === "D" && cutoff < text.length;
    return afterNote && !LINK_SPACE.test(span.text) ? " " : "";
  }
  const gap = text.slice(previous.end, span.start);
  const join =
    JOINER_PATTERN.test(gap) ||
    (cutoff < text.length && POSSESSIVE_GAP.test(gap));
  return previous.label === span.label && join ? gap : " ";
}

function cleanField(text: string) {
  return text.trim().replace(TRAILING_JOINER_PATTERN, "");
}

// A tag name can end with a cue word. Only clean what follows the tag.
function cleanPrefix(text: string, range: ProseRange) {
  const keep = range.tagEnd ?? 0;
  return (
    text.slice(0, keep) + text.slice(keep).replace(TRAILING_CUE, "")
  ).trim();
}

const BEFORE_DEADLINE = /^\s+before\s+$/iu;
const POSSESSIVE_DAY = /^(?<day>\S+?)['’]s(?:\s+(?<event>.+))?$/iu;
const POSSESSIVE_GAP = /^['’]s\s+$/iu;
const EVENT_START =
  /^(?<day>[^'’]+?)(?<suffix>['’]s)\s+(?:\d+(?:(?:[:.]\d\d)*\s*[ap]m\b|[:.]\d\d(?:[:-]\d+)*|\.\d+)|\S(?:[\p{L}\p{M}\p{N}]|[-‐‑]\p{L})*)/iu;

const DASH = /\p{Pd}/u;

interface ProseRange {
  cutoff: number;
  end: number;
  last: "T" | "D" | null;
  linkStart?: number;
  noteContinues?: boolean;
  tagEnd?: number;
}

/** Inspect the whole first word, even if the deadline owns only part of it.
 * A restored gap can overlap the suffix without interrupting the word. */
function eventStart(text: string, span: Span, range: ProseRange, next?: Span) {
  const { cutoff, linkStart } = range;
  const match =
    cutoff < text.length
      ? EVENT_START.exec(text.slice(span.start, linkStart))
      : null;
  const { day, suffix } = match?.groups ?? {};
  if (!(match && day && suffix)) {
    return;
  }
  const dayEnd = span.start + day.length;
  const end = dayEnd + suffix.length;
  const eventEnd = span.start + match[0].length;
  const interrupted = cutoff < eventEnd && (!next || next.end > cutoff);
  const overlaps = next?.label === "T" && next.start <= end;
  if (
    dayEnd <= Math.min(span.end, cutoff) &&
    (interrupted || overlaps || span.end > end)
  ) {
    // A completed name ends with its own field, even after a dismissal.
    const last =
      interrupted || overlaps ? Math.max(span.end, eventEnd) : span.end;
    const words = text.slice(end, last).trim();
    // Classify the part already read, or the first part of an unread name.
    // A continuation can complete a clock but cannot turn a name into one.
    const head = text.slice(end, span.end).trim() || words.split(DASH, 1)[0];
    const event =
      head && head !== words && !namesTime(head, true) ? head : words;
    return { day, end, event, interrupted };
  }
}

const NUMBERED_NAME = /^\p{N}+\p{L}/u;

function namesTime(event: string, recovering: boolean) {
  const { phrase, tokens } = readWhen(event);
  // A name can begin with an ordinal ("first fitting") or a number ("3D").
  const { day, time } = phrase;
  const name =
    recovering &&
    tokens.at(-1)?.kind === "word" &&
    ((day?.type === "monthDay" && day.months === null) ||
      (time && NUMBERED_NAME.test(event)));
  return ((day || time) && !name) || phrase.part || phrase.repeat;
}

/** "before Friday’s review" keeps "before review" even if the model
 * included the name in the deadline. "before today’s 3 pm" is just a time. */
function deadlineContext(
  range: ProseRange,
  due: Span,
  next: Span | undefined,
  text: string,
  continued: ReturnType<typeof eventStart>
) {
  const cue = text.slice(range.end, due.start);
  const before = BEFORE_DEADLINE.test(cue);
  if (!(before || (continued && ONLY_SPACE.test(cue)))) {
    return "";
  }
  const labelled = POSSESSIVE_DAY.exec(due.text)?.groups;
  const name = continued ?? labelled;
  const resumes = next?.label === range.last;
  const split = resumes && POSSESSIVE_GAP.test(text.slice(due.end, next.start));
  if (!(name || split)) {
    return "";
  }
  const day = readWhen(name?.day ?? due.text).phrase.day;
  if (
    day?.type !== "weekday" &&
    day?.type !== "relative" &&
    day?.type !== "date"
  ) {
    return "";
  }
  // A separate cue returns when the same field resumes after the day.
  const dayOnly = labelled ? !labelled.event : split;
  const joiner = before && resumes && dayOnly ? " before" : "";
  if (!name?.event || namesTime(name.event, !!continued)) {
    range.end = continued?.end ?? range.end;
    if (continued?.interrupted) {
      range.cutoff = range.end;
    }
    return joiner;
  }
  if (!continued) {
    return ` before ${name.event}`;
  }
  // Keep every character of the event name the deadline already owns.
  if (range.last === "D") {
    recoverWord(range, text, continued.end, due.end, "D");
  }
  range.end = Math.max(continued.end, Math.min(due.end, range.cutoff));
  return cue.trimEnd() + text.slice(continued.end, range.end);
}

const NOTE_LABEL = /^\.\s+(?!notes?\b|description\b)(?<heading>\p{L}+:\s+)$/iu;

/** A sequence of labelled notes ("Owner: Imani. Approval: Rosa") needs
 * its labels to tell the values apart. A single field heading stays out. */
function noteHeading(spans: Span[], index: number, text: string) {
  const labelAt = (i: number) => {
    const span = spans[i];
    const previous = spans[i - 1];
    return span?.label === "D" && previous
      ? NOTE_LABEL.exec(text.slice(previous.end, span.start))?.groups?.heading
      : undefined;
  };
  const heading = labelAt(index);
  return heading && (labelAt(index - 1) || labelAt(index + 1)) ? heading : "";
}

/** The part of a title or description carried by this span and its gaps. */
function appendProse(
  prose: { D: string; T: string },
  span: Span,
  spans: Span[],
  index: number,
  text: string,
  range: ProseRange
) {
  const due = spans[index + 1];
  const label = span.label === "D" ? "D" : "T";
  const heading = noteHeading(spans, index, text);
  if (label === "D" && (due?.end ?? text.length) > range.cutoff) {
    recoverWord(range, text, span.start, span.end, label);
  }
  const end = Math.min(range.cutoff, span.end);
  const words =
    range.cutoff === text.length
      ? span.text
      : text.slice(Math.max(range.end, span.start), end);
  const joiner = proseJoiner(span, spans[index - 1], text, range.cutoff);
  // A moved note value takes its heading but leaves its joiner in Notes.
  if (label === "D" && span.start === range.cutoff) {
    prose.D += joiner;
    range.cutoff -= heading.length;
  }
  if (!words.trim()) {
    // Moving a later value does not leave a cue dangling in earlier notes.
    range.noteContinues ||= label === "D";
    return;
  }
  range.end = end;
  range.last = label;
  const separator = heading ? ". " : joiner;
  prose[label] += (prose[label] && separator) + heading + words;
  if (span.restoredTag) {
    range.tagEnd = prose.T.length;
  }
  const next = spans[index + 2];
  const restored = due?.label === "T" && due.start === end;
  const continued =
    restored || due?.label === "U"
      ? eventStart(text, due, range, next)
      : undefined;
  if (due?.label === "U") {
    prose[label] += deadlineContext(range, due, next, text, continued);
  } else if (continued?.interrupted) {
    // The dismissed date and its interrupted suffix are title again.
    range.cutoff = end;
  }
  if (label === "D" && range.cutoff < text.length) {
    // A restored date can complete the note's connector from the title.
    range.noteContinues =
      (restored && !!continued) ||
      ONLY_SPACE.test(text.slice(range.end, range.cutoff));
  }
}

const STARTS_SYMBOL = /^[\p{P}\p{S}]/u;
const ENDS_SYMBOL = /[\p{P}\p{S}]$/u;
const WORD_PERIOD = /[\p{L}\p{N}]\p{M}*\.$/u;
const AMOUNT_PERIOD = /\p{Sc}[\p{N}.,]+\.$/u;
const STARTS_LETTER = /^\p{L}/u;
const NUMBER_SEPARATOR = /\p{N}[.,]$/u;
const STARTS_NUMBER = /^\p{N}/u;
const LAST_WORD = /(?<!\S)\S+$/u;
// In a range such as "9:30-9:45", a split after the dash belongs to the second clock.
const LAST_CLOCK = /(?<![^\s–—-])[^\s–—-]+(?:\s+[aph](?:\.m?)?)?\s*$/iu;
const FIRST_WORD = /^[^\s\p{Ps}\p{Pi}]+/u;
const BARE_INITIAL = /^[ap](?!\.?m\b)/iu;
const SECOND_CLOCK = /[-–—]\d.*$/u;
const DOTTED_END = /\.m$/iu;

// A partial clock can already read as a time. An interrupted clock
// consumes at least one token from the next word when read together.
function splitClock(head: string, word: string) {
  // A separate "a" can start the next instruction. A period can
  // finish "p.m." but also follow an already complete "pm".
  const next = word.replace(TRAILING_PUNCTUATION_PATTERN, "");
  if (BARE_INITIAL.test(next) || !(next || DOTTED_END.test(head))) {
    return false;
  }
  // A spaced suffix must complete one clock before any range dash.
  const spaced = head.trimEnd() !== head;
  const part = spaced ? next.replace(SECOND_CLOCK, "") : word;
  const tokens = tokenize(head + part);
  return (
    tokens[0]?.kind === "time" &&
    (!spaced || tokens.length === 1) &&
    tokens.length <= tokenize(part).length
  );
}

/** WordPiece can separate punctuation inside a clock or a note value.
 * Only move text owned by this field into the literal title. */
function recoverWord(
  range: ProseRange,
  text: string,
  start: number,
  end: number,
  field: "D" | "time"
) {
  const { cutoff } = range;
  if (cutoff >= text.length || start >= cutoff) {
    return;
  }
  // A colon left outside the schedule span can still be the last token.
  const pattern = field === "D" ? LAST_WORD : LAST_CLOCK;
  const head = pattern.exec(text.slice(start, cutoff))?.[0];
  const word = FIRST_WORD.exec(text.slice(cutoff, range.linkStart))?.[0] ?? "";
  const tail =
    field === "D" ? word.replace(TRAILING_PUNCTUATION_PATTERN, "") : word;
  if (!(head && tail) || cutoff - head.length >= end) {
    return;
  }
  const split =
    field === "D"
      ? STARTS_SYMBOL.test(tail) ||
        ENDS_SYMBOL.test(head.replace(TRAILING_PUNCTUATION_PATTERN, "")) ||
        (WORD_PERIOD.test(head) &&
          !AMOUNT_PERIOD.test(head) &&
          STARTS_LETTER.test(tail)) ||
        (NUMBER_SEPARATOR.test(head) && STARTS_NUMBER.test(tail))
      : splitClock(head, tail);
  if (split) {
    range.cutoff -= head.length;
  }
}

function collectFields(
  original: Span[],
  now: Temporal.ZonedDateTime,
  text: string,
  unread?: Encoded["unread"]
) {
  const spans = prepareSpans(original, text);
  const hasStart = spans.some(({ label }) => label === "S");
  const elapsed =
    (hasStart || spans.some(({ label }) => label === "M")) &&
    ELAPSED_CUE.test(text.normalize("NFKC"));
  const prose = { D: "", M: "", R: "", T: "" };
  const range: ProseRange = {
    cutoff: text.length,
    end: 0,
    last: null,
    ...unread,
  };
  const schedule: Record<"S" | "U", Schedule> = {
    S: { pieces: [] },
    U: { pieces: [] },
  };
  let correction = -1;
  let previous: Span | undefined;
  for (let index = 0; index < spans.length; index += 1) {
    const current = spans[index];
    if (!current) {
      break;
    }
    const offset = elapsed ? collectOffset(spans, index, text, hasStart) : null;
    const span = offset?.span ?? current;
    const { label } = span;
    if (label === "S" || label === "U" || label === "R") {
      recoverWord(range, text, span.start, span.end, "time");
    }
    switch (label) {
      case "S":
      case "U":
        appendSchedule(schedule[label], span, previous, now, text);
        break;
      case "D":
      case "T":
        appendProse(prose, span, spans, index, text, range);
        break;
      case "M":
      case "R":
        prose[label] += (prose[label] && " ") + span.text;
        break;
      case "F":
        if (CORRECTION_PATTERN.test(span.text)) {
          correction = span.start;
        }
        break;
      case "G":
      case "L":
        break;
      default:
        label satisfies never;
    }
    previous = span;
    index = offset?.lastIndex ?? index;
  }
  return {
    hasStart,
    prose,
    range,
    spans,
    links: spans.filter(({ label }) => label === "L"),
    startPieces: selectSchedule(schedule.S, correction),
    duePieces: selectSchedule(schedule.U, correction),
    dueSpan: schedule.U.first,
  };
}

/**
 * "every weekday 9am" as the repeat "every weekday" and the start "9am":
 * the model reads both as one repeat. A repeat with no time comes back whole.
 */
export function splitRepeatTime(span: Span): Span[] {
  const words = [...span.text.matchAll(/\S+/gu)];
  for (let index = 1; index < words.length; index += 1) {
    const at = words[index]?.index ?? 0;
    const before = readWhen(span.text.slice(0, at)).phrase;
    const after = readWhen(span.text.slice(at)).phrase;
    const piece = (from: number, to: number, label: Label): Span => ({
      end: span.start + to,
      label,
      start: span.start + from,
      text: span.text.slice(from, to),
    });
    const head = span.text.slice(0, at).trimEnd().length;
    if (before.repeat && !before.time && isClockOnly(after)) {
      return [piece(0, head, "R"), piece(at, span.text.length, "S")];
    }
    if (isClockOnly(before) && after.repeat && !after.time) {
      return [piece(0, head, "S"), piece(at, span.text.length, "R")];
    }
  }
  return [span];
}

/** Anchor a repeat with no start, or a clock with no day, to the selected
 * day. A clock already past on today's slot still means tomorrow. */
function scheduleAnchor(
  { hasStart, startPieces, prose }: ReturnType<typeof collectFields>,
  now: Temporal.ZonedDateTime,
  selected?: Temporal.PlainDate
) {
  if (!selected) {
    return now;
  }
  const { day, repeat, start, today } = startPieces.phrase;
  const onSlot = hasStart
    ? !(day || repeat || start || today || selected.equals(now.toPlainDate()))
    : !!prose.R;
  return onSlot ? selected.toZonedDateTime(now.timeZoneId) : now;
}

const WORD_GAP = /^\s+$/u;
const LINK_SPACE = /^\s+/u;
// Normalization can leave a combining mark just after the labelled word.
const TITLE_GAP = /^[\s\p{M}]*$/u;

/** Omit active links by position. A comma after a link stays attached. */
function withoutLinks(text: string, links: Span[], from: number, to: number) {
  let cursor = from;
  let result = "";
  const part = (end: number) => {
    const words = text.slice(cursor, end);
    return cursor === from ? words : words.replace(LINK_SPACE, " ");
  };
  for (const link of links) {
    if (link.start >= cursor && link.end <= to) {
      result += part(link.start).trimEnd();
      cursor = link.end;
    }
  }
  return result + part(to);
}

function resolveTitle(
  { links, prose, range, spans }: ReturnType<typeof collectFields>,
  text: string
) {
  const { cutoff, end } = range;
  if (cutoff === text.length) {
    return sentence(cleanField(prose.T).replace(LEADING_TO_PATTERN, ""));
  }
  const gap = withoutLinks(text, links, end, cutoff);
  const continues =
    range.last === "T" && (TITLE_GAP.test(gap) || JOINER_PATTERN.test(gap));
  const start = continues ? end : Math.max(end, cutoff);
  const tail = withoutLinks(text, links, start, text.length).trimEnd();
  const first = spans.find((s) => s.label === "T");
  if (!(first && prose.T)) {
    return tail.trimStart();
  }
  const clipped = spans.some((s) => s.label === "T" && s.end > cutoff);
  const prefix =
    continues || clipped ? prose.T.trimStart() : cleanPrefix(prose.T, range);
  const title = continues
    ? prefix + tail
    : `${prefix.trimEnd()} ${tail.trimStart()}`;

  // A partial last word can already belong to the request. A restored
  // field starts at the previous end and owns its gap.
  const [filler, head, next] = spans;
  const request =
    filler?.label === "F" &&
    first === head &&
    !TRAILING_PUNCTUATION_PATTERN.test(filler.text) &&
    WORD_GAP.test(text.slice(filler.end, first.start));
  const split =
    next?.label === "T" &&
    next.start === cutoff &&
    WORD_GAP.test(text.slice(first.end, cutoff));
  const last = split ? next.end : first.end;
  const source = cleanField(
    text.slice(first.start, request ? last : Math.min(first.end, cutoff))
  );
  const skip = first.restoredTag
    ? 0
    : (LEADING_TO_PATTERN.exec(source)?.[0].length ?? 0);
  return sentence(title.slice(skip).trimStart());
}

/** Resolve labelled spans into task fields. Dates resolve against `now`. */
export function resolveFields({
  defaultDay,
  now: reference,
  spans: original,
  text,
  unread,
}: {
  /** A selected day anchors a time or repeat with no start day of its own. */
  defaultDay?: Temporal.PlainDate;
  now: Temporal.ZonedDateTime;
  spans: Span[];
  /** The input, so split fields keep their punctuation. */
  text: string;
  unread?: Encoded["unread"];
}): TaskFields {
  const fields = collectFields(original, reference, text, unread);
  const { prose, range, links, startPieces, duePieces, dueSpan } = fields;
  const now = scheduleAnchor(fields, reference, defaultDay);
  const repeatText = cleanField(prose.R);
  const repeat = repeatText
    ? resolveRepeat(
        repeatText,
        startPieces.text,
        duePieces,
        repeatEndCue(dueSpan, text),
        now
      )
    : weekdayList(startPieces, now);
  const start = repeat && !repeatText ? null : resolvePieces(startPieces, now);
  const anchor = repeat ?? start;
  // An explicit start can make this an overnight task. A default day-part
  // time cannot move the deadline to a different day.
  let dueFrom = now;
  if (anchor && isClockOnly(duePieces.phrase)) {
    const clock =
      repeat?.time && repeatText
        ? readWhen(`${repeatText} ${startPieces.text}`).phrase.time
        : startPieces.phrase.time;
    dueFrom = anchor.date.toZonedDateTime({
      plainTime: clock && anchor.time ? anchor.time : undefined,
      timeZone: now.timeZoneId,
    });
  }
  const due = resolvePieces(duePieces, dueFrom);
  const note = range.noteContinues ? prose.D.trim() : cleanField(prose.D);

  return {
    allDay: takesWholeDays(anchor),
    description: sentence(note) || null,
    dueDate: due?.date ?? anchor?.lastDay ?? null,
    durationMinutes:
      parseDuration(cleanField(prose.M)) ?? rangeMinutes(anchor ?? null),
    links: links.map(({ text: link }) => toLink(link)),
    recurrence: anchor?.recurrence ?? null,
    startDate: anchor?.date ?? null,
    startTime: repeat?.time ?? start?.time ?? null,
    title: resolveTitle(fields, text),
  };
}

const ALTERNATIVE_PATTERN = /\b(?:or|either)\b/iu;

/**
 * A start that lists several weekdays ("gym mon wed fri at 6am") repeats
 * weekly on them, unless they're alternatives ("mon or tue").
 */
function weekdayList(
  { text, phrase, tokens }: SchedulePiece,
  now: Temporal.ZonedDateTime
) {
  if (
    !(phrase.repeat || hasWeekdayList(tokens)) ||
    phrase.lastDay?.type === "weekday" ||
    ALTERNATIVE_PATTERN.test(text)
  ) {
    return null;
  }
  const resolved = resolveWhen(parsePhrase(tokens, true), { now });
  const recurrence = resolved?.recurrence;
  return recurrence?.freq === "WEEKLY" && recurrence.byDay.length >= 2
    ? resolved
    : null;
}

const UNTIL_GAP_PATTERN =
  /\b(?<cue>until|till|til|thru|through|ending(?: on)?)\s*$/iu;

/** As in "every Sunday through January". */
export function deadlineEndsRepeat(spans: Span[], text: string) {
  const due = spans
    .filter(({ label }) => label === "U")
    .sort((a, b) => a.start - b.start)[0];
  return repeatEndCue(due, text) !== null;
}

/** Whether the first due span follows "until"/"through" (a repeat's end). */
function repeatEndCue(due: Span | undefined, text: string) {
  const cue =
    due &&
    UNTIL_GAP_PATTERN.exec(
      text.slice(Math.max(0, due.start - 20), due.start)
    )?.groups?.cue?.toLowerCase();
  if (!cue) {
    return null;
  }
  return cue === "through" || cue === "thru" ? "through" : "until";
}

/** "all day", or a range of days with no time ("dec 19-21"). */
function takesWholeDays(when: ReturnType<typeof resolveWhen>) {
  return Boolean(when?.allDay || (when?.lastDay && !when.time));
}

/** Minutes in an explicit time range ("2-2:30"). */
function rangeMinutes(when: ReturnType<typeof resolveWhen>) {
  if (!(when?.end && when.time)) {
    return null;
  }
  const minutes = when.date
    .toPlainDateTime(when.time)
    .until(when.end, { largestUnit: "minutes" }).minutes;
  return minutes > 0 ? minutes : null;
}

/**
 * A repeat with its anchor: "every monday" starting "next week", or "every
 * month" by "the 1st". Falls back to the repeat phrase alone.
 */
function resolveRepeat(
  repeatText: string,
  startText: string,
  due: SchedulePiece,
  endCue: "through" | "until" | null,
  now: Temporal.ZonedDateTime
) {
  const base =
    endCue && due.text ? `${repeatText} ${endCue} ${due.text}` : repeatText;
  const clockDeadline = isClockOnly(due.phrase);
  const repeatCutoff =
    !endCue && clockDeadline ? resolveWhen(due.phrase, { now })?.time : null;
  const resolve = (text: string) =>
    resolveWhen(text, { now, repeating: true, repeatCutoff });
  return (
    (startText ? resolve(`${base} starting ${startText}`) : null) ??
    (!endCue && due.text && !clockDeadline
      ? resolve(`${base} on ${due.text}`)
      : null) ??
    resolve(base)
  );
}
