/**
 * Date phrase → tokens. Numeric dates and clock times become single
 * tokens; words are lowercased and corrected to canonical
 * English ("tmrw" → "tomorrow", "wedensday" → "wednesday").
 */
import {
  ALIASES,
  APPROXIMATE_CLOCK_CUES,
  CLOCK_CUES,
  CORRECTABLE,
  DAY_PARTS,
  lookup,
  MONTHS,
  NUMBER_WORDS,
  OFFSET_LEADS,
  OFFSET_TAIL,
  ORDINAL_WORDS,
  UNIT_WORD_PATTERN,
  VULGAR_FRACTION,
  vulgarFractionValue,
  WEEKDAYS,
  ZONES,
} from "./lexicon";

export type Token =
  | { kind: "date"; day: number; month: number; year: number | null }
  | {
      kind: "time";
      hour: number;
      minute: number;
      /** "am"/"pm" as written, "24" for a 24-hour clock, null when bare. */
      meridiem: "am" | "pm" | "24" | null;
    }
  | { kind: "number"; value: number; digits: string; ordinal: boolean }
  | { kind: "fraction"; value: number }
  | { kind: "word"; text: string }
  | { kind: "symbol"; text: string };

const NON_ASCII = /\P{ASCII}/u;
const SPACES = /\s+/gu;
const POSSESSIVE = /'s?$/u;
const LETTERS_ONLY = /^\p{L}+$/u;
const DIGIT_LED = /^\d/u;
const FRACTION_GLYPHS = new RegExp(`(${VULGAR_FRACTION})`, "gu");
const MIXED_FRACTION = new RegExp(`(\\d*)(${VULGAR_FRACTION})`, "yu");

function normalizeText(text: string) {
  // NFKC turns vulgar fractions into slash-separated numbers, which can look like dates.
  const normalized = NON_ASCII.test(text)
    ? text
        .split(FRACTION_GLYPHS)
        .map((part, index) => (index % 2 === 0 ? part.normalize("NFKC") : part))
        .join("")
    : text;
  return (
    normalized
      .toLowerCase()
      .replaceAll(/[’‘]/gu, "'")
      .replaceAll(/\b(?<meridiem>[ap])\.m\b\.?/gu, "$1m")
      .replaceAll(/-ish\b/gu, "ish")
      .replaceAll(/\bleap day\b/gu, "february 29")
      .replaceAll(
        /\b(?:close of business|end of (?:the )?(?:business |work(?:ing)? )?day)\b/gu,
        "eod"
      )
      // Separators typed instead of spaces: "oct+28", "next_tue".
      .replaceAll(/(?<=[\p{L}\d])[+_](?=[\p{L}\d])/gu, " ")
      .replaceAll(
        /\b(?<tens>twenty|thirty)[- ](?<unit>first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/gu,
        (_m, tens: string, unit: string) =>
          `${(tens === "twenty" ? 20 : 30) + (lookup(ORDINAL_WORDS, unit) ?? 0)}th`
      )
      .replace(SPACES, " ")
      .trim()
  );
}

const DIGIT_ALIASES = new RegExp(
  `(?:${Object.keys(ALIASES)
    .filter((alias) => DIGIT_LED.test(alias))
    .join("|")})(?![\\p{L}])`,
  "uy"
);
const MERIDIEM = String.raw`\s*(a|p)\.?(?:m\b\.?)?(?![\p{L}])(?!\s+(?:day|week|month|year|time|few|couple|bit)\b)`;
export const APPROXIMATE_CLOCK_CUE = APPROXIMATE_CLOCK_CUES.join("|");
export const CLOCK_CUE = CLOCK_CUES.join("|");
const CLOCK_LEAD_BEFORE_DOT = new RegExp(
  `(?:^|[\\s,])(?:${CLOCK_CUE})\\s*$`,
  "u"
);
const CLOCK_BEFORE_DOT = /\d(?::\d{2}|\s*[ap]m|h(?:\d{2})?)\s+(?:at\s+)?$/u;
const CLOCK_AFTER_DOT =
  /^\s+(?:(?:at|around|about|after|before)\s+)?\d{1,2}(?::\d{2}|\s*[ap]m| *h(?:\d{2})?)(?![\p{L}\d])/u;
const CUED_HOUR_AFTER_DOT = /^\s+at\s+\d{1,2}(?=\s|$)/u;
export const OFFSET_LEAD = OFFSET_LEADS.join("|");
export const OFFSET_SUFFIX = `${OFFSET_TAIL.single}|(?:${OFFSET_TAIL.preposition}) (?:${OFFSET_TAIL.anchor})`;
const AMOUNT_WORD = `(?:\\d+(?:[.,]\\d+)?${VULGAR_FRACTION}?|${VULGAR_FRACTION}|half|quarter|${Object.keys(NUMBER_WORDS).join("|")})`;
const RANGE_SEPARATOR = " *(?:[-–—]| to ) *";
const AMOUNT_LEAD = new RegExp(
  `(?:^|\\s)(?:${OFFSET_LEAD}|every|each) +(?:${AMOUNT_WORD}${RANGE_SEPARATOR})?$`,
  "u"
);
const ELAPSED_SUFFIX = new RegExp(`^ (?:${OFFSET_SUFFIX})\\b`, "u");
const AMOUNT_UNIT = `(?:${UNIT_WORD_PATTERN})(?![\\p{L}\\p{M}\\d])`;
const QUANTITY_RANGE = `(?:${RANGE_SEPARATOR}${AMOUNT_WORD})?`;
const DECIMAL_QUANTITY = new RegExp(
  `\\d+\\.\\d+(?=${QUANTITY_RANGE} *${AMOUNT_UNIT})`,
  "yu"
);
const DOT_DATE_LEAD = /(?:^| )on +$/u;

const DATE_CONTEXT_WORDS = new Set([
  ...MONTHS,
  ...WEEKDAYS,
  ...Object.keys(DAY_PARTS),
  "today",
  "tomorrow",
  "yesterday",
  "tonight",
  "noon",
  "midnight",
]);
const DATE_CONTEXT_ALIASES = Object.keys(ALIASES).filter((alias) =>
  DATE_CONTEXT_WORDS.has(ALIASES[alias] ?? "")
);
const DATE_CONTEXT = new RegExp(
  String.raw`\b(?:${[...DATE_CONTEXT_WORDS, ...DATE_CONTEXT_ALIASES].join("|")})\b|\b\d{1,2}/\d{1,2}\b|\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b`,
  "u"
);
const DOTTED_CLOCK_ZONE = new RegExp(
  `^ *(?:in )?(?:${Object.keys(ZONES).join("|")})\\b`,
  "u"
);

function dottedDateOrClock(match: RegExpExecArray): Token {
  const before = match.input.slice(0, match.index);
  const after = match.input.slice(match.index + match[0].length);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const date = dateToken(hour, minute, null);
  const clock =
    match[2]?.length === 2 && hour <= 23
      ? timeToken(hour, minute, undefined, match[1]?.startsWith("0"))
      : null;

  if (date && (match[3] || DOT_DATE_LEAD.test(before) || hour > 23)) {
    return date;
  }
  // A separate clock can establish a date if no other date or clock cue
  // already qualifies this pair.
  if (
    date &&
    (CLOCK_BEFORE_DOT.test(before) ||
      (!CLOCK_LEAD_BEFORE_DOT.test(before) &&
        (CLOCK_AFTER_DOT.test(after) || CUED_HOUR_AFTER_DOT.test(after)))) &&
    !(
      DATE_CONTEXT.test(before) ||
      DATE_CONTEXT.test(after) ||
      DOTTED_CLOCK_ZONE.test(after)
    )
  ) {
    return date;
  }
  return clock ?? { kind: "symbol", text: match[0] };
}

/** Token patterns, tried in order at each position. */
type Lexeme = [RegExp, (match: RegExpExecArray) => Token | Token[] | null];
const NUMERIC_LEAD = new RegExp(`\\d|${VULGAR_FRACTION}`, "u");
const NUMERIC_LEXEMES: Lexeme[] = [
  // "2moro", "2nite": aliases that start with a digit.
  [DIGIT_ALIASES, (m) => wordTokens(m[0])],
  [
    MIXED_FRACTION,
    (m) => ({
      kind: "fraction",
      value: Number(m[1]) + vulgarFractionValue(m[2] ?? ""),
    }),
  ],
  // 2026-11-14, 2026/11/14
  [
    /(?<year>\d{4})[-/.](?<month>\d{1,2})[-/.](?<day>\d{1,2})(?![\d])/uy,
    (m) => dateToken(Number(m[3]), Number(m[2]), Number(m[1])),
  ],
  // Prefer day first with dots and month first with slashes or dashes.
  // Swap the order if the preferred month is impossible.
  [
    /(?<first>\d{1,2})(?<separator>[-/.])(?<second>\d{1,2})\2(?<year>\d{4}|\d{2})(?![\d:])/uy,
    (m) => {
      const year = Number(m[4]) + ((m[4] ?? "").length === 2 ? 2000 : 0);
      const [first, second] = [Number(m[1]), Number(m[3])];
      return shortDate(first, second, year, m[2] === ".");
    },
  ],
  [
    /(?<first>\d{1,2})\/(?<second>\d{1,2})(?![\d/])/uy,
    (m) => shortDate(Number(m[1]), Number(m[2]), null),
  ],
  // A standalone zero-padded month-day heading ("03-12"). A range with
  // a clock cue or an explicit meridiem falls through to clock parsing.
  [
    /(?<month>\d{2})-(?<day>\d{2})(?![\d:])/uy,
    (m) =>
      m.input === m[0] && (m[1]?.startsWith("0") || m[2]?.startsWith("0"))
        ? dateToken(Number(m[2]), Number(m[1]), null)
        : null,
  ],
  // 10:30, 4:30pm, 15:30h, 10:30:00; "07:00" is a 24-hour clock.
  [
    new RegExp(
      String.raw`(\d{1,2}):(\d{2})(?::\d{2})?(?:${MERIDIEM}|\s*(h)(?![\p{L}]))?`,
      "yu"
    ),
    (m) =>
      timeToken(
        Number(m[1]),
        Number(m[2]),
        m[3],
        m[4] === undefined && (m[1] ?? "").startsWith("0")
      ),
  ],
  // A unit-bearing decimal is an amount even when its digits fit a clock.
  [DECIMAL_QUANTITY, (m) => ({ kind: "fraction", value: Number(m[0]) })],
  // 4pm, 4.30pm, 930am and shorthand such as 4p.
  [
    new RegExp(String.raw`(\d{1,2})(?:\.?(\d{2}))?${MERIDIEM}`, "yu"),
    (m) => timeToken(Number(m[1]), Number(m[2] ?? 0), m[3]),
  ],
  [
    /(?<day>\d{1,2})\.(?<month>\d{1,2})(?<closingDot>\.(?!\d))?(?![\d.])/uy,
    dottedDateOrClock,
  ],
  // Compact 24-hour clock: "18 h 30", "7h45", "8h".
  [
    /(?<hour>\d{1,2}) *h(?: *(?<minute>\d{2}))?(?![\p{L}\d])/uy,
    (m) => {
      const before = m.input.slice(0, m.index);
      return AMOUNT_LEAD.test(before) ||
        ELAPSED_SUFFIX.test(m.input.slice(m.index + m[0].length))
        ? null
        : timeToken(Number(m[1]), Number(m[2] ?? 0), undefined, true);
    },
  ],
  [
    /(?<ordinal>\d{1,2})(?:st|nd|rd|th)(?![\p{L}])|\d+/uy,
    ({ 0: text, groups }) => {
      const digits = groups?.ordinal ?? text;
      return {
        kind: "number",
        digits,
        ordinal: groups?.ordinal !== undefined,
        value: Number(digits),
      };
    },
  ],
];

const TEXT_LEXEMES: Lexeme[] = [
  // "Dec18": split a known month from its day. Other words keep digits.
  [
    /(?<month>[a-z]+)(?=\d{1,2}(?!\d))/uy,
    (m) => {
      const canonical = lookup(ALIASES, m[0]) ?? m[0];
      return MONTH_NAMES.has(canonical)
        ? { kind: "word", text: canonical }
        : null;
    },
  ],
  // "v1.2": don't reinterpret its last segment as a clock.
  [/[\p{L}]+\d+(?:\.\d+)+/uy, (m) => ({ kind: "word", text: m[0] })],
  [/[\p{L}][\p{L}\p{N}'\p{M}]*/uy, (m) => wordTokens(m[0])],
  [
    /[-–—/,:.+&@~()!?;]/uy,
    (m) => ({ kind: "symbol", text: m[0] === "—" ? "–" : m[0] }),
  ],
];

function shortDate(
  first: number,
  second: number,
  year: number | null,
  dotted = false
) {
  return first > 12 || (dotted && second <= 12)
    ? dateToken(first, second, year)
    : dateToken(second, first, year);
}

function dateToken(
  day: number,
  month: number,
  year: number | null
): Token | null {
  return month >= 1 && month <= 12 && day >= 1 && day <= 31
    ? { day, kind: "date", month, year }
    : null;
}

function timeToken(
  hour: number,
  minute: number,
  meridiem?: string,
  /** Written with a leading zero ("07:00"). */
  padded = false
): Token | null {
  if (minute > 59 || hour > 24) {
    return null;
  }
  if (meridiem) {
    return hour >= 1 && hour <= 12
      ? { hour, kind: "time", meridiem: meridiem === "a" ? "am" : "pm", minute }
      : null;
  }
  return {
    hour,
    kind: "time",
    meridiem: hour >= 13 || hour === 0 || padded ? "24" : null,
    minute,
  };
}

/** A word in canonical form, or several ("everyday" → "every day"). */
function wordTokens(raw: string): Token | Token[] {
  const word = raw.replace(POSSESSIVE, "");
  const alias = lookup(ALIASES, raw) ?? lookup(ALIASES, word);
  const canonical = alias ?? correct(word);
  return canonical.includes(" ")
    ? canonical.split(" ").map((text): Token => ({ kind: "word", text }))
    : { kind: "word", text: canonical };
}

const MONTH_NAMES = new Set<string>(MONTHS);
const KNOWN = new Set([
  ...Object.values(ALIASES),
  ...Object.keys(NUMBER_WORDS),
  ...Object.keys(ORDINAL_WORDS),
  ...CORRECTABLE,
  ...MONTHS,
  // Zone words aren't typos of date words ("eastern" isn't "easter").
  ...Object.keys(ZONES).flatMap((name) => name.split(" ")),
]);

/** Aliases typos are also corrected toward ("thrus" → "thurs"). */
const SHORTHANDS = ["thurs", "tues", "weds", "tmrw", "tomorow"];
const CORRECTIONS = [...CORRECTABLE, ...SHORTHANDS];

/** The nearest date word for a misspelling, or the word itself. */
function correct(word: string) {
  if (word.length < 4 || KNOWN.has(word) || !LETTERS_ONLY.test(word)) {
    return word;
  }
  const limit = word.length <= 5 ? 1 : 2;
  for (let edits = 1; edits <= limit; edits += 1) {
    const match = CORRECTIONS.find(
      (candidate) =>
        candidate.startsWith(word.charAt(0)) &&
        withinEdits(word, candidate, edits)
    );
    if (match) {
      return lookup(ALIASES, match) ?? match;
    }
  }
  return word;
}

const NAMES = [...WEEKDAYS, ...MONTHS, "tomorrow"];
/** Not "satu", which is also a name. */
const LAST_WORD = /(?<!\S)(?!satu$)[a-z]{4,}$/u;

/** With the name still being typed at its end: "by frid" is "by friday". */
export function finishName(text: string) {
  const word = LAST_WORD.exec(text.toLowerCase())?.[0] ?? "?";
  const name = NAMES.find((candidate) => candidate.startsWith(word)) ?? word;
  return text + name.slice(word.length);
}

/** At most two edits matter. At the first mismatch try an insertion,
 * deletion, substitution or adjacent transposition. */
function withinEdits(a: string, b: string, edits: number): boolean {
  if (edits === 0) {
    return a === b;
  }
  if (Math.abs(a.length - b.length) > edits) {
    return false;
  }
  let i = 0;
  while (i < a.length && a[i] === b[i]) {
    i += 1;
  }
  if (i === a.length || i === b.length) {
    return true;
  }
  const tailA = a.slice(i + 1);
  const tailB = b.slice(i + 1);
  return (
    withinEdits(tailA, tailB, edits - 1) ||
    withinEdits(tailA, b.slice(i), edits - 1) ||
    withinEdits(a.slice(i), tailB, edits - 1) ||
    (a[i] === tailB[0] &&
      b[i] === tailA[0] &&
      withinEdits(tailA.slice(1), tailB.slice(1), edits - 1))
  );
}

/** Tokens of a date phrase. Unreadable characters are skipped. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  if (!text) {
    return tokens;
  }
  const normalized = normalizeText(text);
  scan: for (let index = 0; index < normalized.length;) {
    if (normalized[index] === " ") {
      index += 1;
      continue;
    }
    const lexemes = NUMERIC_LEAD.test(normalized.charAt(index))
      ? NUMERIC_LEXEMES
      : TEXT_LEXEMES;
    for (const [pattern, build] of lexemes) {
      pattern.lastIndex = index;
      const match = pattern.exec(normalized);
      const token = match && build(match);
      if (!token) {
        continue;
      }
      if (Array.isArray(token)) {
        tokens.push(...token);
      } else {
        tokens.push(token);
      }
      index += match[0].length;
      continue scan;
    }
    index += 1;
  }
  return tokens;
}

const BARE_CLOCK = new RegExp(
  String.raw`^(?:(?:at|${APPROXIMATE_CLOCK_CUE}) )?(?!0\d)\d{1,2}(?:[:.]\d{2})?$`,
  "iu"
);
const MORNING = /\b(?:morning|a\.?m)\b/iu;
const LATE_DAY_PARTS = Object.keys(DAY_PARTS).filter(
  (part) => part !== "morning"
);
const LATE_DAY = new RegExp(
  String.raw`\b(?:tonight|${LATE_DAY_PARTS.join("|")}|p\.?m)\b`,
  "iu"
);
/** Already pm by itself: "20:00pm" isn't a clock, and would lose its hour. */
const AFTERNOON_CLOCK = /(?:1[3-9]|2[0-3]):[0-5]\d$/u;

/** A later bare number can borrow the meridiem written in an earlier span. */
export function inheritMeridiem(clock: string, day: string) {
  if (!BARE_CLOCK.test(clock)) {
    return clock;
  }
  if (MORNING.test(day)) {
    return `${clock}am`;
  }
  return LATE_DAY.test(day) && !AFTERNOON_CLOCK.test(clock)
    ? `${clock}pm`
    : clock;
}
