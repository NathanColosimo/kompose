import type { Temporal } from "temporal-polyfill";
import {
  hasWeekdayList,
  isElapsedOffset,
  parsePhrase,
} from "./datetime/grammar";
import {
  APPROXIMATE_CLOCK_CUE,
  CLOCK_CUE,
  inheritMeridiem,
  OFFSET_LEAD,
  OFFSET_SUFFIX,
  tokenize,
} from "./datetime/tokens";
import { parseDuration } from "./duration";
import type { TaskRecurrence } from "./recurrence";
import type { Label, Span } from "./spans";
import { isClockOnly, readWhen, resolveWhen } from "./when";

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
  `^\\s*(?:,\\s*)?(?:(?:at|${APPROXIMATE_CLOCK_CUE})\\s+)?$`,
  "iu"
);
const SPOKEN_SEPARATOR_PATTERN = /^\s+(?:dash|comma|new line)\s+$/iu;
const OFFSET_LEAD_PATTERN = new RegExp(`^(?:${OFFSET_LEAD})$`, "iu");
const DOTTED_PAIR_PATTERN = /^\d{1,2}\.\d{2}(?:\.|\s|$)/u;
const DOTTED_CLOCK_CUE_PATTERN = new RegExp(
  `(?:^|\\s)(?<cue>${CLOCK_CUE})\\s+$`,
  "iu"
);
const DOTTED_DATE_CUE_PATTERN = /(?:^|\s)on\s+$/iu;
const RANGE_CUE_PATTERN = /(?:^|\s)(?<cue>from|between)\s+$/iu;
const RANGE_JOINER_PATTERN = /^\s*(?:to|until|till|through|[-–—])\s*$/iu;
const HOUR_DASH_RANGE = /^\d{2}[-–—]\d{2}$/u;
const START_DATE_HEADING = /^\s*[-–—]\s+\S/u;
const BETWEEN_PATTERN = /(?:^| )between /iu;

/** Restore a cue that sits just outside the labelled schedule. */
function withScheduleContext(span: Span, text?: string) {
  const phrase = span.text.trim();
  if (!text) {
    return phrase;
  }
  const dotted = DOTTED_PAIR_PATTERN.test(phrase);
  if (!(dotted || HOUR_DASH_RANGE.test(phrase))) {
    return phrase;
  }
  const prefix = text.slice(0, span.start);
  const cue = (dotted ? DOTTED_CLOCK_CUE_PATTERN : RANGE_CUE_PATTERN).exec(
    prefix
  )?.groups?.cue;
  if (cue) {
    return `${cue} ${phrase}`;
  }
  if (
    dotted &&
    (DOTTED_DATE_CUE_PATTERN.test(prefix) ||
      (!prefix.trim() && START_DATE_HEADING.test(text.slice(span.end))))
  ) {
    return `on ${phrase}`;
  }
  return phrase;
}

/** A new clock corrects the earlier one, except inside a time range. */
function scheduleJoiner(
  gap: string,
  previous: string,
  piece: string,
  now: Temporal.ZonedDateTime
) {
  const range =
    RANGE_JOINER_PATTERN.test(gap) ||
    (BETWEEN_PATTERN.test(previous) && gap.trim().toLowerCase() === "and");
  const spoken =
    SPOKEN_SEPARATOR_PATTERN.test(gap) && OFFSET_LEAD_PATTERN.test(previous);
  const plainJoin = WHEN_JOINER_PATTERN.test(gap) ? gap : null;
  if (!(range || spoken || plainJoin !== null)) {
    return null;
  }
  if (isClockOnly(readWhen(piece).phrase)) {
    const before = readWhen(previous).phrase;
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
  pieces: string[];
}

type SchedulePiece = ReturnType<typeof readWhen>;

/** Across separate expressions, keep the first date and the last clock. */
function selectSchedule(
  { first, pieces }: Schedule,
  correction: number
): SchedulePiece & { clock?: SchedulePiece; day?: SchedulePiece } {
  if (pieces.length <= 1) {
    return readWhen(pieces[0] ?? "");
  }
  let day: SchedulePiece | undefined;
  let clock: SchedulePiece | undefined;
  const corrected = correction > (first?.start ?? 0);
  for (const text of pieces) {
    const piece = readWhen(text);
    if (isClockOnly(piece.phrase)) {
      clock = piece;
    } else if (!day || corrected) {
      day = piece;
    }
  }
  if (day && clock) {
    const text = `${day.text} ${clock.text}`;
    return { ...readWhen(text), clock, day };
  }
  return day ?? clock ?? readWhen("");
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
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function toLink(text: string) {
  const trimmed = text.replace(TRAILING_PUNCTUATION_PATTERN, "");
  return SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const VERSION_LEAD =
  /\b(?:version|release|build|chapter|section|episode|(?:install|upgrade|downgrade) +[\w-]+)\s*$/iu;
const SHORT_VERSION_LEAD = /\bv$/iu;
const PLACE_NUMBER_LEAD =
  /\b(?:aisle|room|rm|gate|platform|track|bay|dock|door|lane|row|seat|table|unit|apt|suite|floor|level|lot|bin|shelf|slot|locker|page|pg|step|item|question|problem|lesson|module|exit|pier|court|hole|stall|booth)\s*$/iu;
const PLAIN_TITLE_NUMBER = /^\d+(?=\s|$)/u;
const DOTTED_TITLE_NUMBER = /^\d+(?:\.\d+)+(?=\s|$)/u;
const TITLE_ACRONYM = /^(?:UM|AM)$/u;

/** Recover title words picked up by the model at a schedule boundary. */
function titlePrefix(span: Span, before: string) {
  if (PLACE_NUMBER_LEAD.test(before)) {
    return PLAIN_TITLE_NUMBER.exec(span.text)?.[0];
  }
  if (
    span.label === "S" &&
    (SHORT_VERSION_LEAD.test(before) || VERSION_LEAD.test(before))
  ) {
    return DOTTED_TITLE_NUMBER.exec(span.text)?.[0];
  }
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

function repairTitleBoundaries(spans: Span[], text?: string) {
  if (!text) {
    return;
  }
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    if (span && isTitleNumber(spans, i, text)) {
      spans[i] = { ...span, label: "T" };
      continue;
    }
    if (!span || spans[i - 1]?.label !== "T") {
      continue;
    }
    if (
      span.label === "F" &&
      spans[i + 1]?.label === "T" &&
      TITLE_ACRONYM.test(span.text)
    ) {
      spans[i] = { ...span, label: "T" };
      continue;
    }
    if (span.label !== "S" && span.label !== "U") {
      continue;
    }
    const prefix = titlePrefix(span, text.slice(0, span.start));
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
    if ((includesStart || !hasStartSpan) && isElapsedOffset(tokenize(phrase))) {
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
  text?: string
) {
  schedule.first ??= span;
  const last = schedule.pieces.at(-1);
  if (last && previous?.label === span.label) {
    const gap = text?.slice(previous.end, span.start);
    if (gap !== undefined || span.start - previous.end <= 1) {
      const piece = span.text.trim();
      const joiner = scheduleJoiner(gap ?? "", last, piece, now);
      if (joiner !== null) {
        schedule.pieces[schedule.pieces.length - 1] += ` ${joiner} ${piece}`;
        return;
      }
    }
  }
  schedule.pieces.push(withScheduleContext(span, text));
}

function proseJoiner(span: Span, previous: Span | undefined, text?: string) {
  if (!(previous && text !== undefined)) {
    return " ";
  }
  if (previous.end === span.start) {
    return "";
  }
  if (previous.label === span.label) {
    const gap = text.slice(previous.end, span.start);
    if (JOINER_PATTERN.test(gap)) {
      return gap;
    }
  }
  return " ";
}

function assembleFields(
  original: Span[],
  now: Temporal.ZonedDateTime,
  text?: string
) {
  const spans = [...original].sort((a, b) => a.start - b.start);
  repairTitleBoundaries(spans, text);
  const hasStart = spans.some(({ label }) => label === "S");
  const elapsed =
    text && ELAPSED_CUE.test(text.normalize("NFKC")) ? text : undefined;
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
    const offset = elapsed
      ? collectOffset(spans, index, elapsed, hasStart)
      : null;
    const span = offset?.span ?? current;
    const { label } = span;
    switch (label) {
      case "S":
      case "U":
        appendSchedule(schedule[label], span, previous, now, text);
        break;
      case "D":
      case "T":
        prose[label] +=
          (prose[label] ? proseJoiner(span, previous, text) : "") + span.text;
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
    description: sentence(cleanField(prose.D)) || null,
    duration: cleanField(prose.M),
    links: (text ? spans : original)
      .filter(({ label }) => label === "L")
      .map(({ text: link }) => toLink(link)),
    repeatText: cleanField(prose.R),
    startPieces: selectSchedule(schedule.S, correction),
    duePieces: selectSchedule(schedule.U, correction),
    dueSpan: schedule.U.first,
    title: sentence(cleanField(prose.T).replace(LEADING_TO_PATTERN, "")),
  };
}

function cleanField(text: string) {
  return text.trim().replace(TRAILING_JOINER_PATTERN, "");
}

/**
 * The title for a form that has only some of a task's fields: what was read
 * as `fields` and the filler go, and everything else read stays in it. An
 * event has no tags or due date, so "#work" and "friday" in "by friday"
 * stay in its title.
 */
export function titleWithout(original: Span[], fields: Label[], text?: string) {
  const dropped = new Set<Label>(["F", ...fields]);
  const spans = [...original].sort((a, b) => a.start - b.start);
  repairTitleBoundaries(spans, text);
  let title = "";
  let previous: Span | undefined;
  for (const each of spans) {
    const span: Span = dropped.has(each.label) ? each : { ...each, label: "T" };
    if (span.label === "T") {
      title += (title ? proseJoiner(span, previous, text) : "") + span.text;
    }
    previous = span;
  }
  return sentence(cleanField(title).replace(LEADING_TO_PATTERN, ""));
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
  const {
    description,
    duePieces,
    dueSpan,
    duration,
    links,
    repeatText,
    startPieces,
    title,
  } = assembleFields(original, now, text);
  const startText = startPieces.text;
  const dueText = duePieces.text;
  const clockDeadline = !!dueText && isClockOnly(duePieces.phrase);

  const repeat = repeatText
    ? resolveRepeat({
        clockDeadline,
        due: duePieces,
        now,
        repeatText,
        startText,
        endCue: repeatEndCue(dueSpan, text),
      })
    : weekdayList(startPieces, now);
  const start = repeat && !repeatText ? null : resolvePieces(startPieces, now);
  const anchor = repeat ?? start;
  // An explicit start can make this an overnight task. A default day-part
  // time cannot move the deadline to a different day.
  const dueFrom =
    anchor && clockDeadline
      ? anchor.date.toZonedDateTime({
          plainTime:
            anchor.time &&
            (repeat?.time
              ? readWhen(`${repeatText} ${startText}`).phrase.time
              : startPieces.phrase.time)
              ? anchor.time
              : undefined,
          timeZone: now.timeZoneId,
        })
      : now;
  const due = resolvePieces(duePieces, dueFrom);

  return {
    description,
    dueDate: due?.date ?? null,
    durationMinutes: parseDuration(duration) ?? rangeMinutes(start),
    links,
    recurrence: (repeat ?? start)?.recurrence ?? null,
    startDate: anchor?.date ?? null,
    startTime: repeat?.time ?? start?.time ?? null,
    title,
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

/**
 * Whether the deadline read is where a repeat ends ("every Sunday through
 * January"), for a form that keeps a deadline's words but not a repeat's.
 */
export function deadlineEndsRepeat(spans: Span[], text?: string) {
  const due = spans
    .filter(({ label }) => label === "U")
    .sort((a, b) => a.start - b.start)[0];
  return repeatEndCue(due, text) !== null;
}

/** Whether the first due span follows "until"/"through" (a repeat's end). */
function repeatEndCue(due: Span | undefined, text?: string) {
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
  due,
  endCue,
  now,
  repeatText,
  startText,
}: {
  clockDeadline: boolean;
  due: SchedulePiece;
  endCue: "through" | "until" | null;
  now: Temporal.ZonedDateTime;
  repeatText: string;
  startText: string;
}) {
  const dueText = due.text;
  const base =
    endCue && dueText ? `${repeatText} ${endCue} ${dueText}` : repeatText;
  const repeatCutoff =
    !endCue && clockDeadline ? resolveWhen(due.phrase, { now })?.time : null;
  const candidates = [
    startText && `${base} starting ${startText}`,
    !endCue && dueText && !clockDeadline && `${base} on ${dueText}`,
    base,
  ];
  // The fullest reading that resolves wins.
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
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
