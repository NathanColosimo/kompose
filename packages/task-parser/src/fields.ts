import type { Temporal } from "temporal-polyfill";
import {
  CYRILLIC,
  normalizeAmbiguousWeekdays,
  withHinglishContext,
} from "./datetime/lexicon";
import {
  APPROXIMATE_CLOCK_CUE,
  CLOCK_CUE,
  DOTTED_DATE_CUE,
  LOCAL_CLOCK_CUE,
  LOCAL_OFFSET_LEAD,
  OFFSET_LEAD,
  OFFSET_SUFFIX,
} from "./datetime/tokens";
import { parseDuration } from "./duration";
import type { TaskRecurrence } from "./recurrence";
import type { Label, Span } from "./spans";
import {
  hasExplicitClock,
  isClockOnly,
  isElapsedPhrase,
  resolveWhen,
} from "./when";

export interface TaskFields {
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
const CORRECTION_PATTERN =
  /\b(?:actually|make (?:it|that)|no (?:wait|sorry)|instead|i mean|scratch that|change (?:it|that) to)\b/iu;
const WHEN_JOINER_PATTERN = new RegExp(
  `^\\s*(?:,\\s*)?(?:(?:at|${APPROXIMATE_CLOCK_CUE}|${LOCAL_CLOCK_CUE})\\s+)?$`,
  "iu"
);
const SPOKEN_SEPARATOR_PATTERN = /^\s+(?:dash|comma|new line)\s+$/iu;
const OFFSET_LEAD_PATTERN = new RegExp(`^(?:${OFFSET_LEAD})$`, "iu");
const DOTTED_PAIR_PATTERN = /^\d{1,2}\.\d{2}(?:\.|\s|$)/u;
const DOTTED_CLOCK_CUE_PATTERN = new RegExp(
  `(?:^|\\s)(?<cue>${CLOCK_CUE}|${LOCAL_CLOCK_CUE})\\s+$`,
  "iu"
);
const DOTTED_DATE_CUE_PATTERN = new RegExp(
  `(?:^|\\s)(?:${DOTTED_DATE_CUE})\\s+$`,
  "iu"
);
const RANGE_CUE_PATTERN = /(?:^|\s)(?<cue>from|between)\s+$/iu;
const RANGE_JOINER_PATTERN = /^\s*(?:to|until|till|through|[-–—])\s*$/iu;
const HOUR_DASH_RANGE = /^\d{2}[-–—]\d{2}$/u;
const START_DATE_HEADING = /^\s*[-–—]\s+\S/u;
const TRAILING_DOTTED_PAIR = /(?:^| )(?<pair>\d{1,2}\.\d{2}\.?)$/u;
const BETWEEN_PATTERN = /(?:^| )between /iu;
const BARE_CLOCK_PATTERN =
  /^(?:at |around |about )?(?!0\d)\d{1,2}(?:[:.]\d{2})?$/iu;
const MORNING_PATTERN = /\b(?:morning|a\.?m)\b/iu;
const EVENING_PATTERN = /\b(?:tonight|evening|night|afternoon|p\.?m)\b/iu;

/**
 * The text of every `label` span. Neighbouring pieces keep what separated
 * them in the input when it's only punctuation or "and" ("notes; more
 * notes"), so a field reads the same however finely it was split.
 */
function textOf(spans: Span[], label: Label, text?: string) {
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  let result = "";
  let previous: Span | null = null;
  for (const span of ordered) {
    if (span.label === label) {
      const gap =
        previous?.label === label && text !== undefined
          ? text.slice(previous.end, span.start)
          : "";
      result +=
        !result ||
        JOINER_PATTERN.test(gap) ||
        (text !== undefined && previous?.end === span.start)
          ? gap
          : " ";
      result += span.text;
    }
    previous = span;
  }
  return result.trim().replace(TRAILING_JOINER_PATTERN, "");
}

function whenJoiner(gap: string, previous: string): string | null {
  if (WHEN_JOINER_PATTERN.test(gap)) {
    return gap;
  }
  // "[S:after] dash [S:ten minutes]" is a single elapsed offset.
  return OFFSET_LEAD_PATTERN.test(previous) &&
    SPOKEN_SEPARATOR_PATTERN.test(gap)
    ? ""
    : null;
}

/** Restore a cue that sits just outside the labelled schedule. */
function withScheduleContext(
  phrase: string,
  span: Span,
  now: Temporal.ZonedDateTime,
  text?: string
) {
  const prefix = text?.slice(0, span.start) ?? "";
  const startsDotted = DOTTED_PAIR_PATTERN.test(phrase);
  if (startsDotted || HOUR_DASH_RANGE.test(phrase)) {
    const cue = RANGE_CUE_PATTERN.exec(prefix)?.groups?.cue;
    if (cue) {
      return `${cue} ${phrase}`;
    }
  }
  const cue = startsDotted
    ? DOTTED_CLOCK_CUE_PATTERN.exec(prefix)?.groups?.cue
    : undefined;
  if (cue) {
    return `${cue} ${phrase}`;
  }
  const suffix = text?.slice(span.end) ?? "";
  if (
    startsDotted &&
    (DOTTED_DATE_CUE_PATTERN.test(prefix) ||
      (!prefix.trim() && START_DATE_HEADING.test(suffix)))
  ) {
    return `on ${phrase}`;
  }
  if (CYRILLIC.test(text ?? phrase)) {
    const pair = TRAILING_DOTTED_PAIR.exec(phrase)?.groups?.pair;
    if (pair) {
      const beforePair = phrase.slice(0, -pair.length);
      if (
        !(
          DOTTED_CLOCK_CUE_PATTERN.test(beforePair) ||
          resolveWhen(beforePair, { now })
        )
      ) {
        return `${beforePair}on ${pair}`;
      }
    }
  }
  return phrase;
}

/** A range separator joins two clocks even though both can parse alone. */
function isClockRangeJoiner(gap: string, left: string, right: string) {
  return (
    (RANGE_JOINER_PATTERN.test(gap) ||
      (gap.trim().toLowerCase() === "and" && BETWEEN_PATTERN.test(left))) &&
    hasExplicitClock(left) &&
    isClockOnly(right)
  );
}

function scheduleJoiner(
  gap: string,
  previous: string,
  piece: string,
  now: Temporal.ZonedDateTime
) {
  if (isClockRangeJoiner(gap, previous, piece)) {
    return gap;
  }
  const joiner = whenJoiner(gap, previous);
  // A new clock can correct an earlier one even without a spoken separator.
  return joiner !== null &&
    isClockOnly(piece) &&
    resolveWhen(previous, { now })?.time
    ? null
    : joiner;
}

/** Join adjacent pieces of a schedule ("Saturday" + "Nov 7 at 8pm"). */
function collectWhenPieces(
  spans: Span[],
  label: Label,
  now: Temporal.ZonedDateTime,
  text?: string
) {
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  const pieces: string[] = [];
  let first: Span | undefined;
  for (const [index, span] of ordered.entries()) {
    if (span.label !== label) {
      continue;
    }
    first ??= span;
    const previous = ordered[index - 1];
    const gap = text?.slice(previous?.end ?? 0, span.start);
    const piece = withHinglishContext(span.text.trim(), text);
    const preceding = pieces.at(-1);
    const separator =
      gap ?? (span.start - (previous?.end ?? 0) <= 1 ? "" : null);
    if (previous?.label === label && preceding && separator !== null) {
      const joiner = scheduleJoiner(separator, preceding, piece, now);
      if (joiner !== null) {
        pieces[pieces.length - 1] += ` ${joiner} ${piece}`;
        continue;
      }
    }
    pieces.push(withScheduleContext(piece, span, now, text));
  }
  return { first, pieces };
}

/** Across separate expressions, keep the first date and the last clock-only piece. */
function whenPieces(
  spans: Span[],
  label: Label,
  now: Temporal.ZonedDateTime,
  text?: string
) {
  const { first, pieces } = collectWhenPieces(spans, label, now, text);
  const days = pieces.filter((piece) => !isClockOnly(piece));
  // "thursday the 29th, actually make that wednesday": the last one wins.
  const corrected =
    days.length > 1 &&
    spans.some(
      (span) =>
        span.label === "F" &&
        CORRECTION_PATTERN.test(span.text) &&
        span.start > (first?.start ?? 0)
    );
  const day = (corrected ? days.at(-1) : days[0]) ?? null;
  const clock = pieces.findLast((piece) => isClockOnly(piece)) ?? null;
  return { clock, day, text: [day, clock].filter(Boolean).join(" ") };
}

/** "7:30" after "tomorrow morning" is 7:30am; "8" after "tonight" is 8pm. */
function withMeridiemOf(day: string, clock: string) {
  if (!BARE_CLOCK_PATTERN.test(clock)) {
    return clock;
  }
  if (MORNING_PATTERN.test(day)) {
    return `${clock}am`;
  }
  return EVENING_PATTERN.test(day) ? `${clock}pm` : clock;
}

/** A day piece read on its own, with the clock piece's time when there is one. */
function resolvePieces(
  { clock, day, text }: ReturnType<typeof whenPieces>,
  now: Temporal.ZonedDateTime
) {
  if (!(day && clock)) {
    return text ? resolveWhen(text, { now }) : null;
  }
  const date = resolveWhen(day, { now });
  // "thanksgiving" + "3pm ET": read together, so the zone can move the day.
  if (!date?.time) {
    return resolveWhen(`${day} ${withMeridiemOf(day, clock)}`, { now }) ?? date;
  }
  // "tomorrow at 3 … no, 4": the later clock replaces the day's.
  const time = resolveWhen(withMeridiemOf(day, clock), {
    now: date.date.toZonedDateTime({ timeZone: now.timeZoneId }),
  });
  return time?.time ? { ...date, end: time.end, time: time.time } : date;
}

function sentence(text: string) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function toLink(text: string) {
  const trimmed = text.replace(TRAILING_PUNCTUATION_PATTERN, "");
  return SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const AMBIGUOUS_TITLE_WORD = /^(?<word>kal|dom|lun|sab|ven)(?=\s|$)/iu;
const RECIPIENT_LEAD =
  /\b(?:meet|email|call|text|send|ask|tell|ping|message|with|for)\s*$/iu;
const NUMBERED_TITLE_ITEM =
  /\b(?:version|release|build|chapter|section|episode|(?:install|upgrade|downgrade) +[\w-]+)\s*$/iu;
// Words a bare number belongs to ("aisle 7", "gate 5"), never a clock.
const PLACE_NUMBER_LEAD =
  /\b(?:aisle|room|rm|gate|platform|track|bay|dock|door|lane|row|seat|table|unit|apt|suite|floor|level|lot|bin|shelf|slot|locker|page|pg|step|item|question|problem|lesson|module|exit|pier|court|hole|stall|booth)\s*$/iu;
const PLAIN_TITLE_NUMBER = /^\d+(?=\s|$)/u;
const TITLE_ACRONYM = /^(?:UM|AM)$/u;
const VERSION_LEAD = /\bv$/iu;
const DOTTED_TITLE_NUMBER = /^\d+(?:\.\d+)+(?=\s|$)/u;

/** Return title words that a schedule or filler span picked up at its edge. */
function repairTitleBoundaries(spans: Span[], text: string): Span[] {
  return [...spans]
    .sort((a, b) => a.start - b.start)
    .flatMap((span, index, ordered) => {
      const previous = ordered[index - 1];
      const next = ordered[index + 1];
      if (previous?.label !== "T") {
        return [span];
      }
      if (
        span.label === "F" &&
        next?.label === "T" &&
        TITLE_ACRONYM.test(span.text)
      ) {
        return [{ ...span, label: "T" }];
      }
      if (span.label !== "S" && span.label !== "U") {
        return [span];
      }
      const prefix = text.slice(0, span.start);
      if (PLACE_NUMBER_LEAD.test(prefix)) {
        return splitTitlePrefix(span, PLAIN_TITLE_NUMBER.exec(span.text)?.[0]);
      }
      if (span.label !== "S") {
        return [span];
      }
      const word = AMBIGUOUS_TITLE_WORD.exec(span.text)?.groups?.word;
      const hasLocalizedCue =
        word &&
        (withHinglishContext(span.text, text) !== span.text ||
          normalizeAmbiguousWeekdays(span.text.toLowerCase()) !==
            span.text.toLowerCase());
      let titlePrefix: string | undefined;
      if (word && !hasLocalizedCue && RECIPIENT_LEAD.test(prefix)) {
        titlePrefix = word;
      } else if (
        NUMBERED_TITLE_ITEM.test(prefix) ||
        VERSION_LEAD.test(prefix)
      ) {
        titlePrefix = DOTTED_TITLE_NUMBER.exec(span.text)?.[0];
      }
      return splitTitlePrefix(span, titlePrefix);
    });
}

/** Move the start of a span (`prefix`, when given) back into the title. */
function splitTitlePrefix(span: Span, prefix: string | undefined): Span[] {
  if (!prefix) {
    return [span];
  }
  const end = span.start + prefix.length;
  const rest = span.text.slice(prefix.length).trimStart();
  return [
    { end, label: "T", start: span.start, text: prefix },
    ...(rest ? [{ ...span, start: span.end - rest.length, text: rest }] : []),
  ];
}

const ELAPSED_LEAD_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${OFFSET_LEAD}|${LOCAL_OFFSET_LEAD})\\s+$`,
  "iu"
);
const ELAPSED_SUFFIX_PATTERN = new RegExp(`^\\s+(?:${OFFSET_SUFFIX})\\b`, "iu");
const ELAPSED_JOINER = /^\s*(?:(?:to|and|of)\s+|[-–—]\s*)?$/iu;
const KAL = /^kal$/iu;
const TAK = /^\s+tak\b/iu;
const KAL_TAK = /^kal\s+tak$/iu;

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
    if ((includesStart || !hasStartSpan) && isElapsedPhrase(phrase)) {
      matched = {
        lastIndex: at,
        span: { end: last.end, label: "S", start: first.start, text: phrase },
      };
    }
    previous = last;
  }
  return matched;
}

function interpretScheduleSpans(spans: Span[], text: string) {
  const result: Span[] = [];
  const hasStart = spans.some(({ label }) => label === "S");
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index];
    if (!span) {
      break;
    }
    const offset = collectOffset(spans, index, text, hasStart);
    if (offset) {
      result.push(offset.span);
      index = offset.lastIndex;
    } else if (
      span.label === "S" &&
      (KAL_TAK.test(span.text) ||
        (KAL.test(span.text) && TAK.test(text.slice(span.end))))
    ) {
      result.push({ ...span, label: "U" });
    } else {
      result.push(span);
    }
  }
  return result;
}

/** Resolve labelled spans into task fields. Dates resolve against `now`. */
export function resolveFields({
  now,
  spans: original,
  text,
}: {
  now: Temporal.ZonedDateTime;
  spans: Span[];
  /** The input, so split fields keep their punctuation. */
  text?: string;
}): TaskFields {
  const spans = text
    ? interpretScheduleSpans(repairTitleBoundaries(original, text), text)
    : original;
  const startPieces = whenPieces(spans, "S", now, text);
  const duePieces = whenPieces(spans, "U", now, text);
  const startText = startPieces.text;
  const dueText = duePieces.text;
  const repeatText = withHinglishContext(textOf(spans, "R"), text);
  const clockDeadline = isClockOnly(dueText);

  const repeat = repeatText
    ? resolveRepeat({
        clockDeadline,
        dueText,
        now,
        repeatText,
        startText,
        endCue: repeatEndCue(spans, text),
      })
    : weekdayList(startText, now);
  const start = repeat && !repeatText ? null : resolvePieces(startPieces, now);
  const anchor = repeat ?? start;
  // An explicit start can make this an overnight task. A default day-part
  // time cannot move the deadline to a different day.
  const dueFrom =
    anchor && clockDeadline
      ? anchor.date.toZonedDateTime({
          plainTime:
            anchor.time &&
            hasExplicitClock(
              repeat?.time ? `${repeatText} ${startText}` : startText
            )
              ? anchor.time
              : undefined,
          timeZone: now.timeZoneId,
        })
      : now;
  const due = resolvePieces(duePieces, dueFrom);

  const startDate = repeat?.date ?? start?.date ?? null;
  return {
    description: sentence(textOf(spans, "D", text)) || null,
    dueDate: due?.date ?? null,
    durationMinutes: parseDuration(textOf(spans, "M")) ?? rangeMinutes(start),
    links: spans
      .filter((span) => span.label === "L")
      .map((span) => toLink(span.text)),
    recurrence: (repeat ?? start)?.recurrence ?? null,
    startDate,
    startTime: repeat?.time ?? start?.time ?? null,
    title: sentence(textOf(spans, "T", text).replace(LEADING_TO_PATTERN, "")),
  };
}

const ALTERNATIVE_PATTERN = /\b(?:or|either)\b/iu;

/**
 * A start that lists several weekdays ("gym mon wed fri at 6am") repeats
 * weekly on them, unless they're alternatives ("mon or tue").
 */
function weekdayList(startText: string, now: Temporal.ZonedDateTime) {
  if (!startText || ALTERNATIVE_PATTERN.test(startText)) {
    return null;
  }
  const resolved = resolveWhen(startText, { now, repeating: true });
  const recurrence = resolved?.recurrence;
  return recurrence?.freq === "WEEKLY" && recurrence.byDay.length >= 2
    ? resolved
    : null;
}

const UNTIL_GAP_PATTERN =
  /\b(?<cue>until|till|til|thru|through|ending(?: on)?)\s*$/iu;

/** Whether the first due span follows "until"/"through" (a repeat's end). */
function repeatEndCue(spans: Span[], text?: string) {
  const due = spans.find((span) => span.label === "U");
  const cue =
    due &&
    text &&
    UNTIL_GAP_PATTERN.exec(
      text.slice(Math.max(0, due.start - 20), due.start)
    )?.groups?.cue?.toLowerCase();
  if (!cue) {
    return null;
  }
  return cue === "through" || cue === "thru" ? "through" : "until";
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
function resolveRepeat({
  clockDeadline,
  dueText,
  endCue,
  now,
  repeatText,
  startText,
}: {
  clockDeadline: boolean;
  dueText: string;
  endCue: "through" | "until" | null;
  now: Temporal.ZonedDateTime;
  repeatText: string;
  startText: string;
}) {
  const base =
    endCue && dueText ? `${repeatText} ${endCue} ${dueText}` : repeatText;
  const repeatCutoff =
    !endCue && clockDeadline ? resolveWhen(dueText, { now })?.time : null;
  const candidates = [
    startText && `${base} starting ${startText}`,
    !endCue && dueText && !clockDeadline && `${base} on ${dueText}`,
    base,
  ].filter(Boolean) as string[];
  // The fullest reading that resolves wins.
  for (const candidate of candidates) {
    const resolved = resolveWhen(candidate, {
      now,
      repeating: true,
      repeatCutoff,
    });
    if (resolved) {
      return resolved;
    }
  }
  return null;
}
