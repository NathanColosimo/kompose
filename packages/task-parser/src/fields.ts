import type { Temporal } from "temporal-polyfill";
import type { DaySpec } from "./datetime/grammar";
import {
  hasWeekdayList,
  isElapsedOffset,
  isWholeWeek,
  parsePhrase,
} from "./datetime/grammar";
import { OFFSET_TAIL } from "./datetime/lexicon";
import { isDueNext } from "./datetime/resolve";
import {
  APPROXIMATE_CLOCK_CUE,
  CLOCK_CUE,
  finishName,
  inheritMeridiem,
  OFFSET_LEAD,
  OFFSET_SUFFIX,
  tokenize,
} from "./datetime/tokens";
import { parseDuration } from "./duration";
import type { TaskRecurrence } from "./recurrence";
import type { Label, Span } from "./spans";
import { without } from "./spans";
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

/** "to" left over from "remind me to …" when the filler span stops early. */
const LEADING_TO_PATTERN = /^to\s+(?!do\b)(?=\S+\s+\S)/iu;
export const HASH_PATTERN = /^[#@]./u;
/** What follows a tag that is the heading of the task: ": the list". */
const HEADED_PATTERN = /^\s*[:–—-].*[\p{L}\p{N}\p{S}]/su;
/** What a tag taken out of a text leaves at its ends: "#home - christmas". */
const LOOSE_ENDS_PATTERN = /^[\s,;:|/–—-]+|[\s,;:|/–—-]+$/gu;
/** A letter, a number or a symbol, such as an emoji. */
const WORD_PATTERN = /[\p{L}\p{N}\p{S}]/u;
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
/** "10 to 4", but not "ten to four until six", which has its end. */
const HOUR_TO_RANGE =
  /^\w+ to \w+\b(?!.*\s(?:until|'?till?|through|thru|[-–—])\s)/iu;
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
  // Without its cue, "from [10 to 4]" is ten minutes to four.
  const minutesTo =
    HOUR_TO_RANGE.test(phrase) && readWhen(phrase).phrase.time?.minuteOffset;
  if (!(dotted || minutesTo || HOUR_DASH_RANGE.test(phrase))) {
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
    RANGE_LEAD.test(piece.text) ||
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

/** The address of a link's words. Null if it can't be one ("https://["). */
export function toLink(text: string) {
  const trimmed = text.replace(TRAILING_PUNCTUATION_PATTERN, "");
  const link = SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(link).hostname ? link : null;
  } catch {
    return null;
  }
}

const VERSION_LEAD =
  /\b(?:v|(?:version|release|build|chapter|section|episode|(?:install|upgrade|downgrade) +[\w-]+)\s*)$/iu;
const PLACE_NUMBER_LEAD =
  /\b(?:aisle|room|rm|gate|platform|track|bay|dock|door|lane|row|seat|table|unit|apt|suite|floor|level|lot|bin|shelf|slot|locker|page|pg|step|item|question|problem|quiz|homework|hw|lesson|module|ios|android|exit|pier|court|hole|stall|booth)\s*$/iu;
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

/**
 * What a phrase says of the schedule, whatever else is in it. "A week before
 * the wedding" says nothing: it names no day to count from.
 */
function said(text: string, repeating = false) {
  const { needsDate, shift, unread, ...phrase } = parsePhrase(
    tokenize(text),
    repeating
  );
  return JSON.stringify([phrase, phrase.day && shift]);
}

const WORD_START = /(?<=\s)/u;
/** Words that lead into a time: "right after 5", "over lunch", "my 7am open". */
const TIME_LEAD =
  /^(?:after|an?|before|bright|coming|during|early|following|her|his|just|later?|latest|mid|my|our|over|right|that|wk)\s*$/iu;
/** Words that end one: "9 sharp", "the week", "every day at that time". */
const TIME_END =
  /^(?:a|days?|each|following|m|months?|o['’]?clock|of|only|onwards?|same|sharp|that|the|time|total|weeks?|years?)\s*$/iu;

const RANGE_LEAD = /^(?:to|until|till?|through|thru)\b/iu;

/**
 * The first words of a span that say no time and no length: "Toni" in
 * "Toni tomorrow", all of "half a mile" and "every shift".
 */
function namePrefix(spans: Span[], index: number) {
  const { label = "T", text = "" } = spans[index] ?? {};
  if (label === "M") {
    const alone =
      spans[index - 1]?.label !== "M" && spans[index + 1]?.label !== "M";
    return alone && parseDuration(cleanField(text)) === null && text;
  }
  const isRepeat = label === "R";
  const isName = said(text, isRepeat) === said("");
  if (
    !"SUR".includes(label) ||
    // "Each quarter", "alternate fridays": those words count.
    (isRepeat && !isName) ||
    // "[S:9-5 wed] [R:through friday]" goes on.
    (label !== "U" && RANGE_LEAD.test(text))
  ) {
    return;
  }
  const words = text.split(WORD_START);
  const end = words.findIndex((word) => said(word) !== said(""));
  const last = words
    .slice(0, isName ? undefined : end)
    .findLastIndex(
      (word) => readWhen(word).phrase.unread && !TIME_LEAD.test(word)
    );
  const name = words.slice(0, last + 1).join("");
  const around = (side: Span[]) =>
    side
      .filter((span) => label !== "U" && "SR".includes(span.label))
      .map((span) => span.text)
      .join(" ");
  const before = around(spans.slice(0, index));
  const after = around(spans.slice(index + 1));
  const rest = text.slice(name.length);
  // Not the "last" of "last day of the month", nor any of "[S:once] [S:a day]"
  // or "[R:every monday] … [R:through May]".
  return (
    said(rest, isRepeat) === said(text, isRepeat) &&
    said(`${before} ${rest} ${after}`, isRepeat) ===
      said(`${before} ${text} ${after}`, isRepeat) &&
    name.trimEnd()
  );
}

/** The first words of a text that say all it says: "friday " in "friday after the gym". */
function saysIt(text: string, repeating = false) {
  const words = [...text.split(WORD_START), ""];
  const all = said(text, repeating);
  const enough = words.findIndex(
    (_, i) => said(words.slice(0, i).join(""), repeating) === all
  );
  return words.slice(0, enough).join("");
}

/** Sets apart its last words that say no time: "after the gym" in "friday after the gym". */
function splitTail(span: Span): Span[] {
  const start = span.start + saysIt(span.text, span.label === "R").length;
  const text = span.text.slice(start - span.start);
  return !"SUR".includes(span.label) ||
    // Not "every shift".
    start === span.start ||
    // Nor "three thirty after lunch", "mon-fri 9am for 3 weeks".
    said(text, true) !== said("") ||
    // `deadlineContext` reads "before [U:Friday's review]".
    (span.label === "U" && POSSESSIVE_DAY.test(span.text)) ||
    text
      .split(WORD_START)
      .every((word) => TIME_END.test(word) || !readWhen(word).phrase.unread)
    ? [span]
    : [...without(span, start, span.end), { ...span, start, text }];
}

const BARE_NUMBER = /^\d{1,2}$/u;
const ONLY_SPACE = /^\s*$/u;
const OPENING_PATTERN = /^(?:[\s([,;:|/–—-]|\.\s)+/u;
/** The rest of a word a span cut in two: "[L:maps.app].goo.gl/x". */
const CUT_WORD_PATTERN = /^[./:@_-]*[a-z\d]\S*/iu;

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

/** Whose words left over at a span are: the title's, unless they go on with the note. */
function fieldAt(spans: Span[], index: number) {
  const labels = spans.map(({ label }) => label);
  const before = labels.slice(0, index).findLast((label) => label !== "U");
  if (labels.includes("T") && before !== "D") {
    return "T";
  }
  return labels.includes("D") ? "D" : null;
}

const NOUN_GOES_ON = "about|for|from|of|that|which|with|without";
/**
 * "A task", "Task for", and nothing more. "Reminder for me to" and "reminder
 * that" only ask, as "remind me" does.
 */
const TASK_NOUN_PATTERN = new RegExp(
  `^(?!.*reminder\\s+that$)(?:(?:an?|another|new|the)\\s+)*(?:item|reminder|task|to-?do)(?<goesOn>\\s+(?:${NOUN_GOES_ON}))?$`,
  "iu"
);
/** Left out of a title. Any other word on its own or at the end stays in it. */
const FILLER_PATTERN =
  /^[^\p{L}\p{N}]*(?:actually|also|anyway|btw|comma|cutoff|do|due|fyi|gotta|he+y|hi|i['’]?ll|ish|latest|like|lol|max|me|must|need|new line|o+h|ok(?:ay)?|period|pl[sz]+|please|porfa|reminder|remember|remind|so+|sorry|sry|tag|task|th(?:an)?(?:ks|x)|thank you|then|to|to-?do|tops|u(?:gh|[hm]+)|wait|yeah|ye[ps]|yo)?[^\p{L}\p{N}]*$/iu;
const NAME_GOES_ON_PATTERN = new RegExp(`^(?:${NOUN_GOES_ON})\\b`, "iu");
/** Not "that's" and "that one", which start a remark of their own. */
const CLAUSE_PATTERN = /^(?:that|which|who|whose)\b(?!['’]|\s+one\b)/iu;
const SAME_LINE_PATTERN = /^[^\S\n]*$/u;

/** `span` when it's the title, with only `gap` before or after it on its line. */
const titleAcross = (gap: string, span: Span | undefined) =>
  span?.label === "T" && SAME_LINE_PATTERN.test(gap) ? span : null;

/**
 * Words the title makes no sense without: the noun in "[F:A task] for Sam to
 * look at", and a note that only finishes the title's sentence ("the door
 * [D:that sticks]") or stands in the middle of it.
 */
function completesTitle(spans: Span[], index: number, text: string) {
  const span = spans[index];
  if (!span) {
    return false;
  }
  const previous = spans[index - 1];
  const next = spans[index + 1];
  const before = titleAcross(text.slice(previous?.end, span.start), previous);
  const after = titleAcross(text.slice(span.end, next?.start), next);
  if (span.label === "D") {
    return before && (after || CLAUSE_PATTERN.test(span.text));
  }
  if (span.label !== "F") {
    return false;
  }
  const noun = after && TASK_NOUN_PATTERN.exec(span.text);
  if (noun && (noun.groups?.goesOn || NAME_GOES_ON_PATTERN.test(after.text))) {
    return true;
  }
  // "Maybe call Sam", "call Sam maybe friday", "call Sam friday maybe".
  const inTitle = before || (next?.label ?? fieldAt(spans, index)) === "T";
  return (
    inTitle && !(span.text.includes(" ") || FILLER_PATTERN.test(span.text))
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

/** "Gym repeats friday", "gym friday, repeat". "Repeat blood test" is one more. */
const REPEATS_PATTERN =
  /\b(?:recurring|ongoing|repeat(?:s|ing|\W*$|\W+(?:on\s+)?(?:mon|tue|wed|thu|fri|sat|sun)))/iu;

const START_CUE_PATTERN =
  /\b(?:start(?:s|ing)?|begin(?:s|ning)?|commencing|effective|from|as of)(?: in| of| on)?\s*$/iu;
const STARTS_PATTERN = /\b(?:start|begin|now on)/iu;

/**
 * A day happens once, unless something says that it repeats: a word ("every
 * friday", "weekly sync", "friday all summer"), several days, or when the
 * repeat starts or ends. The model also takes an hour for the end of a repeat:
 * "friday till 2pm", "[S:friday 10pm] [R:till 1am]".
 */
function onceNotRepeat(spans: Span[], text: string) {
  const dated = spans.filter(({ label }) => label === "S" || label === "R");
  const words = dated.map((span) => span.text).join(" ");
  const { phrase, tokens } = readWhen(words);
  const { day, lastDay } = phrase;
  const { repeat, unread } = parsePhrase(tokens, true);
  // "Choir practice tuesday 4pm starting jan 12": a weekday and, apart from it,
  // a first day are every Tuesday from then on.
  const weekly = dated.find(
    (span) => readWhen(span.text).phrase.day?.type === "weekday"
  );
  const first =
    weekly &&
    spans.find((span, i) => {
      const cue = START_CUE_PATTERN.exec(text.slice(0, span.start))?.[0] ?? "";
      const days =
        span === weekly ? span.text : `${weekly.text} ${cue}${span.text}`;
      const both = readWhen(days);
      return (
        "SUR".includes(span.label) &&
        both.phrase.start &&
        // Nor "return package friday from nov 5", "report friday as of jan 1".
        (both.phrase.time ||
          (STARTS_PATTERN.test(days) &&
            // Nor "buy paint friday for the course starting jan 12".
            !WORD_PATTERN.test(
              text.slice(weekly.end, span.start - cue.length)
            ))) &&
        // Not a note's, nor "starting jan 12, tuesday 4pm".
        spans[i - 1]?.label !== "D" &&
        spans[i + 1] !== weekly &&
        // Nor "friday starting monday".
        parsePhrase(both.tokens, true).repeat?.byDay.length === 1
      );
    });
  if (weekly && first) {
    return spans
      .with(spans.indexOf(first), { ...first, label: "S" })
      .with(spans.indexOf(weekly), { ...weekly, label: "R" });
  }
  if (
    // "All summer". One reading leaves "until" out, the other "until 5".
    (phrase.unread && unread) ||
    PLURAL_DAY_PATTERN.test(words) ||
    readWhen(text).phrase.repeat ||
    REPEATS_PATTERN.test(text) ||
    // "Fri 6pm through sun 6pm" is one stretch, "fri 7am through dec 18" isn't.
    (lastDay
      ? lastDay.type !== day?.type
      : hasWeekdayList(tokens) ||
        repeat?.until ||
        repeat?.count ||
        repeat?.span)
  ) {
    return spans;
  }
  return spans.map((span): Span =>
    span.label === "R" ? { ...span, label: "S" } : span
  );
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
    if (previous?.label !== "S") {
      joined.push(span);
      continue;
    }
    const gap = text.slice(previous.end, span.start);
    const range = text.slice(previous.start, span.end);
    if (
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

const MEAL_PATTERN = /\b(?:breakfast|brunch|lunch|dinner|supper)\b/iu;
const MEAL_CUE_PATTERN = new RegExp(
  `(?:^|\\s)(?:${CLOCK_CUE}|b4|with|over|during|until|'?till?)\\s*$`,
  "iu"
);
const MEAL_TIME_PATTERN = /^[\s-]+(?:time|break|hour)\b/iu;
const ORDINAL_PATTERN = /\b(?:first|second|third)\s*$/iu;
const ENDING_PATTERN = /(?:^|\s)(?:until|'?till?|to)\s.*$/iu;

/** The meal in a start or a repeat, unless it only says when ("at lunch"). */
function mealIn(span: Span, text: string) {
  const meal =
    span.label === "S" || span.label === "R"
      ? MEAL_PATTERN.exec(span.text)
      : null;
  return meal && !MEAL_CUE_PATTERN.test(text.slice(0, span.start + meal.index))
    ? meal
    : null;
}

/**
 * "Lunch friday" in one start: the meal is the title, or the end of the one
 * right before it ("Team lunch friday"). Lunch says noon too, unless the rest
 * says when it starts. Only a time: "at lunch", "lunch break" after a title,
 * and a lunch apart from the title ("Call Bob friday lunch").
 */
function splitMeal(
  span: Span,
  titleBefore: Span | undefined,
  next: Span | undefined,
  text: string
): Span[] {
  const meal = mealIn(span, text);
  if (!meal) {
    return [span];
  }
  const before = span.text.slice(0, meal.index);
  const after = span.text.slice(meal.index + meal[0].length);
  // "First lunch friday" isn't on the 1st.
  const lead = ORDINAL_PATTERN.test(before) ? "" : before;
  const twoDays = readWhen(lead).phrase.day && readWhen(after).phrase.day;
  // "[S:Business lunch]", "[S:tomorrow business lunch]": what says no time
  // before it is the title's too.
  const start = span.start + saysIt(lead).length;
  const end = span.start + meal.index + meal[0].length;
  const title: Span = { end, label: "T", start, text: text.slice(start, end) };
  const rest = without(span, start, end).map((each, i) => {
    // A day on each side is one: "Tuesday lunch jan 5", "Next week lunch friday".
    if (twoDays) {
      return { ...each, text: i === 0 ? before + after : "" };
    }
    // The 1 in "friday lunch 1" would be the title's without its cue.
    return BARE_NUMBER.test(each.text) &&
      readWhen(`at ${each.text}`).phrase.time
      ? { ...each, text: `at ${each.text}` }
      : each;
  });
  // The rest can be a start of its own: "[S:lunch] at [S:1:30 friday]".
  const upToNext = next?.label === "S" ? text.slice(end, next.end) : "";
  const saysStart = [...rest.map((each) => each.text), upToNext].some(
    (each) => readWhen(each.replace(ENDING_PATTERN, "")).phrase.time
  );
  if (readWhen(meal[0]).phrase.time && !saysStart) {
    const endsTitle =
      titleBefore &&
      ONLY_SPACE.test(text.slice(titleBefore.end, start)) &&
      !MEAL_TIME_PATTERN.test(text.slice(end));
    if (!endsTitle && (titleBefore || meal[0] === span.text)) {
      return [span];
    }
    // Right before the words it's read with: "noon until 2", "noon friday",
    // also when those are a start of their own.
    const at = end === span.end && rest.length ? span.start : end;
    rest.unshift({ end: at, label: "S", start: at, text: "noon" });
  }
  return [title, ...rest].sort((a, b) => a.start - b.start);
}

/** "1:1", "1-1", "1 on 1", "one on one", but not the date in "1-1-27". */
const ONE_ON_ONE_PATTERN =
  /(?<!\d[./:-])\b(?:1|one)(?:[:-]|[\s-]?on[\s-]?)(?:1|one)s?\b(?![./:-]\d)/iu;

/**
 * "1:1" in "Weekly 1:1 friday 10am" is a meeting, not one o'clock. With the
 * "before" of "Slides before [U:1:1 friday]", it's the title's.
 */
export function withOneOnOne(spans: Span[], text: string) {
  const match = ONE_ON_ONE_PATTERN.exec(text);
  if (!match) {
    return spans;
  }
  const end = match.index + match[0].length;
  return spans.flatMap((span, i): Span[] => {
    if (
      !"SURF".includes(span.label) ||
      span.end <= match.index ||
      span.start >= end
    ) {
      return [span];
    }
    const previous = spans[i - 1];
    let start = match.index;
    if (said(text.slice(span.start, start), true) === said("")) {
      start = previous?.label === "T" ? previous.end : span.start;
    }
    const words = text.slice(start, end).replace(OPENING_PATTERN, "");
    return [
      { end, label: "T" as const, start: end - words.length, text: words },
      ...without(span, start, end),
    ].sort((a, b) => a.start - b.start);
  });
}

/** "Weekly review", "do weekly review": the title's word, and how it repeats. */
const HOW_OFTEN_PATTERN =
  /(?:dai|week|fortnight|month|quarter|year|night|hour)ly$/iu;

/** The words a span starts with, or is, that are the title's or the note's. */
function proseStart(spans: Span[], index: number, text: string) {
  const span = spans[index];
  if (!span) {
    return;
  }
  return (
    (spans[index - 1]?.label === "T" &&
      titlePrefix(span, spans[index + 1], text)) ||
    (span.label === "T" && HASH_PATTERN.test(span.text) && span.text) ||
    namePrefix(spans, index)
  );
}

/**
 * The model's spans as the fields read them: ranges joined, whatever
 * is the title's put back in it, a stretch the model read as a repeat made
 * a start, a meal in a start made the title.
 */
export function prepareSpans(original: Span[], text: string) {
  // Both the model and the markup reader already return spans in text order.
  const ordered = original.some(
    (span, i) => span.start < (original[i - 1]?.start ?? 0)
  )
    ? [...original].sort((a, b) => a.start - b.start)
    : original;
  const typed = ordered.map((span): Span =>
    span.end === text.length && "SUR".includes(span.label)
      ? { ...span, text: finishName(span.text) }
      : span
  );
  // Replace spans in flatMap's new array to leave the model output intact.
  const spans = joinRanges(onceNotRepeat(typed, text), text)
    .flatMap(splitTail)
    .flatMap((span, index, all) =>
      splitMeal(
        span,
        all.slice(0, index).findLast(({ label }) => label === "T"),
        all[index + 1],
        text
      )
    );
  // The words after the last span: "Buy milk [S:friday] instead".
  const field = fieldAt(spans, spans.length);
  const ending = text
    .slice(spans.at(-1)?.end)
    .replace(CUT_WORD_PATTERN, "")
    .replace(OPENING_PATTERN, "");
  if (field && !FILLER_PATTERN.test(ending)) {
    spans.push({
      end: text.length,
      label: field,
      start: text.length - ending.length,
      text: ending,
    });
  }
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    if (
      span &&
      (isTitleNumber(spans, i, text) || completesTitle(spans, i, text))
    ) {
      spans[i] = { ...span, label: "T" };
      continue;
    }
    const prefix = proseStart(spans, i, text);
    if (!(span && prefix)) {
      continue;
    }
    // With the "for" of "Run for [M:half a mile]".
    const end = span.start + prefix.length;
    const words = text
      .slice(spans[i - 1]?.end ?? span.start, end)
      .replace(OPENING_PATTERN, "");
    spans[i] = {
      end,
      label: fieldAt(spans, i) ?? "T",
      start: end - words.length,
      text: words,
    };
    const rest = span.text.slice(prefix.length).trimStart();
    if (rest) {
      spans.splice(i + 1, 0, {
        ...span,
        start: span.end - rest.length,
        text: rest,
      });
    }
  }
  return spans.flatMap((span, i): Span[] => {
    const next = spans[i + 1];
    const often =
      span.label === "R" &&
      span.start < span.end &&
      HOW_OFTEN_PATTERN.exec(span.text);
    if (
      !often ||
      next?.label !== "T" ||
      !SAME_LINE_PATTERN.test(text.slice(span.end, next.start))
    ) {
      return [span];
    }
    // Not the "9am" of "9am daily standup".
    const before = span.text.slice(0, often.index);
    const lead = saysIt(before, true);
    // Nor the "and 8pm" of "8am and 8pm daily meds".
    const from =
      said(before.slice(lead.length)) === said("") ? lead.length : often.index;
    const words = span.text.slice(from).replace(OPENING_PATTERN, "");
    return [
      { ...span, label: "T", start: span.end - words.length, text: words },
      { ...span, start: span.end },
    ];
  });
}

const ELAPSED_LEAD_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${OFFSET_LEAD})\\s+$`,
  "iu"
);
const ELAPSED_SUFFIX_PATTERN = new RegExp(`^\\s+(?:${OFFSET_SUFFIX})\\b`, "iu");
const ELAPSED_CUE = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${OFFSET_LEAD}|${OFFSET_TAIL.single}|${OFFSET_TAIL.preposition})(?![\\p{L}\\p{M}])`,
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
  if (
    !first ||
    !"SM".includes(first.label) ||
    // The noon that "lunch" says has no words of its own.
    first.start === first.end
  ) {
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
      !"SMR".includes(last.label) ||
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

function proseJoiner(span: Span, previous: Span | undefined, text: string) {
  if (!previous || previous.end === span.start) {
    return "";
  }
  const gap = text.slice(previous.end, span.start);
  return previous.label === span.label && JOINER_PATTERN.test(gap) ? gap : " ";
}

function cleanField(text: string) {
  return text.trim().replace(TRAILING_JOINER_PATTERN, "");
}

const BEFORE_DEADLINE = /^\s+before\s+$/iu;
const POSSESSIVE_DAY = /^(?<day>\S+?)['’]s(?:\s+(?<event>.+))?$/iu;
const POSSESSIVE_GAP = /^['’]s\s+$/iu;
const POSSESSIVE_DAY_TYPES = new Set<DaySpec["type"]>([
  "date",
  "relative",
  "weekday",
]);

/** "before Friday’s review" keeps "before review" even if the model
 * included the name in the deadline. "before today’s 3 pm" is just a time. */
function deadlineContext(
  previous: Span,
  due: Span,
  next: Span | undefined,
  text: string
) {
  if (!BEFORE_DEADLINE.test(text.slice(previous.end, due.start))) {
    return "";
  }
  const name = POSSESSIVE_DAY.exec(due.text)?.groups;
  const split =
    next?.label === previous.label &&
    POSSESSIVE_GAP.test(text.slice(due.end, next.start));
  if (!(name || split)) {
    return "";
  }
  const day = readWhen(name?.day ?? due.text).phrase.day;
  if (!(day && POSSESSIVE_DAY_TYPES.has(day.type))) {
    return "";
  }
  if (!name?.event) {
    return next?.label === previous.label ? " before" : "";
  }
  const { phrase } = readWhen(name.event);
  return phrase.day || phrase.time || phrase.part || phrase.repeat
    ? ""
    : ` before ${name.event}`;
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
function prosePart(
  span: Span,
  spans: Span[],
  index: number,
  first: boolean,
  text: string
) {
  const heading = span.label === "D" ? noteHeading(spans, index, text) : "";
  const joiner = heading ? ". " : proseJoiner(span, spans[index - 1], text);
  const due = spans[index + 1];
  const context =
    due?.label === "U"
      ? deadlineContext(span, due, spans[index + 2], text)
      : "";
  return (first ? "" : joiner) + heading + span.text + context;
}

/** "At" only right after a field: not in "bed hold expires at [U:3]". */
const DUE_CUE = /(?:^\s*at|(?<![^\s,(])(?:by|before|b4|due(?: by| at)?))\s+$/iu;

/** The hour that `part` names, comparable. */
const clockIn = (part: string) => {
  const { time, zone } = readWhen(part).phrase;
  return time && JSON.stringify([time, zone]);
};

/** "by 5pm" of "by friday 5pm": a due date is a day, so the words keep its hour. */
function appendDueClock(
  prose: { D: string; T: string },
  due: Span,
  index: number,
  spans: Span[],
  text: string
) {
  const field = fieldAt(spans, index);
  const gap = text.slice(spans[index - 1]?.end ?? 0, due.start);
  const cue = DUE_CUE.exec(gap)?.[0].trim();
  const clock = due.text
    .split(" ")
    .flatMap((_, i, words) => [words.slice(0, i + 1), words.slice(-i - 1)])
    .map((words) => words.join(" "))
    .find(
      (part) =>
        clockIn(part) &&
        clockIn(part) === clockIn(due.text) &&
        !readWhen(part).phrase.day
    );
  if (field && cue && clock) {
    // The model leaves the last dot of "5 p.m." out.
    const dot = text.startsWith(".m.", due.end - 2) ? "." : "";
    prose[field] += `${prose[field] && " "}${cue} ${clock}${dot}`;
  }
}

const LUNCH_PATTERN = /\blunch\b/iu;
/** "Postpone lunch until 2": it starts at 2. */
const PUT_OFF_PATTERN =
  /^(?:please )?(?:move|push|postpone|delay|reschedule|shift|bump|defer|put off)\b/iu;
const LUNCH_END_PATTERN = /(?<=^|\s)(?:until|'?till?)\s+(?<end>.*)$/iu;

/** "Team lunch friday until 2" only says when lunch ends: it starts at noon. */
function lunchUntil(spans: Span[], now: Temporal.ZonedDateTime, text: string) {
  // `splitMeal`'s noon has no words. The model can leave "until" out of a span.
  const words = spans.map((span) =>
    "SUR".includes(span.label) && span.start < span.end
      ? (UNTIL_GAP_PATTERN.exec(text.slice(0, span.start))?.[0] ?? "") +
        span.text
      : ""
  );
  const at = words.findIndex((each) => LUNCH_END_PATTERN.test(each));
  const until = words[at] ?? "";
  const end = LUNCH_END_PATTERN.exec(until)?.groups?.end ?? "";
  const range = until.replace(LUNCH_END_PATTERN, "noon to $<end>");
  const title = spans
    .flatMap((span) => (span.label === "T" ? [span.text] : []))
    .join(" ");
  if (
    // Not "until friday at 1", nor "fridays until march at 1".
    !readWhen(range).phrase.end ||
    parsePhrase(tokenize(until), true).repeat?.until ||
    (resolveWhen(end, { now })?.time?.toString() ?? "") <= "12:00:00" ||
    words.some(
      (each) => readWhen(each.replace(LUNCH_END_PATTERN, "")).phrase.time
    ) ||
    !LUNCH_PATTERN.test(title) ||
    PUT_OFF_PATTERN.test(title)
  ) {
    return spans;
  }
  return spans.flatMap((span, index): Span[] => {
    if (index === at) {
      return [{ ...span, label: span.label === "R" ? "R" : "S", text: range }];
    }
    return span.start < span.end ? [span] : [];
  });
}

function spansToRead(
  original: Span[],
  now: Temporal.ZonedDateTime,
  text: string
) {
  // "Friday 1:1" may go on as "friday 1:15".
  const named = text.endsWith(" 1:1") ? original : withOneOnOne(original, text);
  return lunchUntil(prepareSpans(named, text), now, text);
}

function collectFields(
  original: Span[],
  now: Temporal.ZonedDateTime,
  text: string
) {
  const spans = spansToRead(original, now, text);
  const hasStart = spans.some(({ label }) => label === "S");
  const elapsed =
    spans.some(({ label }) => label === "S" || label === "M") &&
    ELAPSED_CUE.test(text.normalize("NFKC"));
  const prose = { D: "", M: "", R: "", T: "" };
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
    switch (label) {
      case "S":
      case "U":
        appendSchedule(schedule[label], span, previous, now, text);
        if (label === "U") {
          appendDueClock(prose, span, index, spans, text);
        }
        break;
      case "D":
      case "T":
        prose[label] += prosePart(span, spans, index, !prose[label], text);
        break;
      case "M":
        prose.M += ` ${span.text}`;
        break;
      case "R":
        prose.R += ` ${withScheduleContext(span, text)}`;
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
    links: spans
      .filter(({ label }) => label === "L")
      .flatMap(({ text: link }) => toLink(link) ?? []),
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

/**
 * With no title words, the note's are the title beside a tag ("Work: the
 * client is unhappy"), then the filler a tag is the heading of ("Groceries:
 * the list"), or else the tag's own ("Errands tomorrow"). Otherwise the whole
 * text is ("Christmas"), note and all. A link alone leaves the title empty,
 * for its page to give, and so does "#home".
 */
function titleAndNote(
  { links, prose }: ReturnType<typeof collectFields>,
  spans: Span[],
  text: string
) {
  // Nothing was cut out after what comes last: "ask what this is for".
  const wordsOf = (label: "D" | "T") =>
    spans.at(-1)?.label === label
      ? prose[label].trim()
      : cleanField(prose[label]);
  const description = wordsOf("D") || null;
  const title = wordsOf("T").replace(LEADING_TO_PATTERN, "");
  if (title || links.length > 0) {
    return { description, title };
  }
  const tags = spans.filter(({ label }) => label === "G");
  const named = tags.find((tag) => !HASH_PATTERN.test(tag.text));
  let words = text.trim();
  if (tags.length > 0 && description) {
    words = description;
  } else if (named) {
    const next = spans.find(
      ({ label, start }) => start >= named.end && label !== "F"
    );
    const rest = cleanField(text.slice(named.end, next?.start));
    words = HEADED_PATTERN.test(rest)
      ? rest.replace(LOOSE_ENDS_PATTERN, "")
      : named.text;
  } else if (tags.length > 0) {
    words = text;
    for (const tag of tags) {
      words = words.replace(tag.text, "").replace("  ", " ");
    }
    words = words.replace(LOOSE_ENDS_PATTERN, "");
  }
  return {
    description: null,
    title: WORD_PATTERN.test(words) ? words : "",
  };
}

/**
 * The "now" a deadline is read against. One that is only a clock ("tomorrow
 * 2pm, due 4pm") is on the task's own day, `anchor`.
 */
function dueReference(
  { duePieces, startPieces }: ReturnType<typeof collectFields>,
  anchor: ReturnType<typeof resolveWhen>,
  /** The repeat's words, when `anchor` is a repeat's first day. */
  repeatText: string,
  now: Temporal.ZonedDateTime
) {
  if (!(anchor && isClockOnly(duePieces.phrase))) {
    return now;
  }
  // An explicit start can make this an overnight task. A default day-part
  // time cannot move the deadline to a different day.
  const clock =
    anchor.time && repeatText
      ? readWhen(`${repeatText} ${startPieces.text}`).phrase.time
      : startPieces.phrase.time;
  return anchor.date.toZonedDateTime({
    plainTime: clock && anchor.time ? anchor.time : undefined,
    timeZone: now.timeZoneId,
  });
}

/** The deadline, counted from the task's own day when it comes after it. */
function resolveDue(
  fields: ReturnType<typeof collectFields>,
  anchor: ReturnType<typeof resolveWhen>,
  repeatText: string,
  now: Temporal.ZonedDateTime
) {
  const { duePieces } = fields;
  const due = resolvePieces(
    duePieces,
    dueReference(fields, anchor, repeatText, now)
  );
  return due &&
    anchor &&
    isDueNext(duePieces.phrase.day, due.date, anchor.date, now.toPlainDate())
    ? resolvePieces(duePieces, anchor.date.toZonedDateTime(now.timeZoneId))
    : due;
}

/** Resolve labelled spans into task fields. Dates resolve against `now`. */
export function resolveFields({
  defaultDay,
  now: reference,
  spans: original,
  text,
}: {
  /** A selected day anchors a time or repeat with no start day of its own. */
  defaultDay?: Temporal.PlainDate;
  now: Temporal.ZonedDateTime;
  spans: Span[];
  /** The input, so split fields keep their punctuation. */
  text: string;
}): TaskFields {
  const fields = collectFields(original, reference, text);
  const { prose, links, startPieces, duePieces, dueSpan } = fields;
  const now = scheduleAnchor(fields, reference, defaultDay);
  const repeatText = cleanField(prose.R);
  const repeat = repeatText
    ? resolveRepeat(
        repeatText,
        repeatStart(startPieces, text),
        duePieces,
        repeatEndCue(dueSpan, text),
        now
      )
    : weekdayList(startPieces, now);
  const start = repeat && !repeatText ? null : resolvePieces(startPieces, now);
  const anchor = repeat ?? start;
  const due = resolveDue(fields, anchor, repeat ? repeatText : "", now);

  return {
    allDay: takesWholeDays(anchor),
    dueDate: due?.date ?? anchor?.lastDay ?? null,
    durationMinutes: parseDuration(cleanField(prose.M)) ?? rangeMinutes(anchor),
    links,
    recurrence: anchor?.recurrence ?? null,
    startDate: anchor?.date ?? null,
    startTime: repeat?.time ?? start?.time ?? null,
    ...titleAndNote(fields, original, text),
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

const FROM_WEEK_PATTERN =
  /\b(?:start(?:ing|s)?|begin(?:ning|s)?|commencing|kicking off|effective|from|as of|first(?: \w+)?)(?: (?:of|on|with))?\s+(?:this|next|following|coming)\s+week\b|\bweek (?:and )?onwards?\b/iu;

/** Where a repeat starts. "next week" alone is its only week, not its first. */
function repeatStart({ phrase, text: start }: SchedulePiece, text: string) {
  if (!start) {
    return "";
  }
  // The comma keeps "until friday" and "next week" apart.
  return isWholeWeek(phrase.day) && !FROM_WEEK_PATTERN.test(text)
    ? `, ${start}`
    : ` starting ${start}`;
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
    (startText ? resolve(base + startText) : null) ??
    (!endCue && due.text && !clockDeadline
      ? resolve(
          // "By next week" doesn't start there.
          `${base} ${isWholeWeek(due.phrase.day) ? "until end of" : "on"} ${due.text}`
        )
      : null) ??
    resolve(base)
  );
}
