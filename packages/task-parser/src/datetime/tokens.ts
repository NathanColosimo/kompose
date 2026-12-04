/**
 * Date phrase → tokens. Numeric dates and clock times become single
 * tokens; words are lowercased, translated, and corrected to canonical
 * English ("tmrw" → "tomorrow", "wedensday" → "wednesday").
 */
import {
  ALIASES,
  CITY_ZONES,
  CORRECTABLE,
  GERMAN_HOURS,
  JAPANESE,
  lookup,
  MONTHS,
  NUMBER_WORDS,
  normalizeAmbiguousWeekdays,
  normalizeDigits,
  normalizeTimeAmounts,
  ORDINAL_WORDS,
  ROMANCE_HOURS,
  TRANSLATIONS,
  UNIT_WORD_PATTERN,
  VULGAR_FRACTION,
  vulgarFractionValue,
  WEEKDAYS,
  withHinglishContext,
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

const TRANSLATION_PATTERNS = TRANSLATIONS.map(
  ([words, english]) =>
    [
      new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`, "gu"),
      english,
    ] as const
);
const SPACES = /\s+/gu;
const POSSESSIVE = /'s?$/u;
const LETTERS_ONLY = /^\p{L}+$/u;
const DIGIT_LED = /^\d/u;
const WEEKDAY_WORD = WEEKDAYS.join("|");
const WEEKDAY_RANGE = new RegExp(
  `\\b(?:de )?(${WEEKDAY_WORD})(?: by | a )(${WEEKDAY_WORD})\\b`,
  "gu"
);
const ALTERNATE_WEEKDAY = new RegExp(
  `\\bun (${WEEKDAY_WORD}) sur deux\\b`,
  "gu"
);
const GERMAN_HALF = new RegExp(
  `\\bhalb (\\d{1,2}|${Object.keys(GERMAN_HOURS).join("|")})\\b`,
  "gu"
);
/**
 * A Spanish, Italian, French, Portuguese or German hour word after the
 * word for "at" ("a las ocho", "alle otto", "um drei"), or before a Spanish
 * quarter or half ("ocho y media"). After English "at" only German ones:
 * "at once" is not 11:00.
 */
const FOREIGN_HOUR = new RegExp(
  `(?<![\\p{L}])((?:a las|a la|las|às|à|alle|um|at) |all')?(${[
    ...Object.keys(ROMANCE_HOURS),
    ...Object.keys(GERMAN_HOURS),
  ].join("|")})(?![\\p{L}])( y media| y cuarto| menos cuarto)?(?![\\p{L}])`,
  "gu"
);
/** 午後3時半, 3時5分, 15時: am/pm, the hour, then 半 (half) or minutes. */
const JAPANESE_CLOCK =
  /(?<period>午前|午後)?(?<hour>\d{1,2})時(?:(?<half>半)|(?<minute>\d{1,2})分)?/gu;
const JAPANESE_MERIDIEMS: Record<string, string> = { 午前: "am", 午後: "pm" };
const FRACTION_GLYPHS = new RegExp(`(${VULGAR_FRACTION})`, "gu");
const MIXED_FRACTION = new RegExp(`(\\d*)(${VULGAR_FRACTION})`, "yu");

/** Lowercase, other languages to English, curly quotes straightened. */
function normalizeText(text: string) {
  let result = ` ${normalizeDigits(text)
    .replace(
      /(?<!\d)(?<weekday>[2-6])ª(?![\p{L}\d])/gu,
      (_m, weekday: string) => WEEKDAYS[Number(weekday) - 2] ?? ""
    )
    // Keep fraction glyphs distinct from the slashes in numeric dates.
    .split(FRACTION_GLYPHS)
    .map((part, index) => (index % 2 === 0 ? part.normalize("NFKC") : part))
    .join("")
    .toLowerCase()
    .replace(/[’‘]/gu, "'")
    .replace(/\b(?<meridiem>[ap])\.m\b\.?/gu, "$1m")
    .replace(/-ish\b/gu, "ish")
    .replace(/\bleap day\b/gu, "february 29")
    .replace(
      /\b(?:close of business|end of (?:the )?(?:business |work(?:ing)? )?day)\b/gu,
      "eod"
    )
    // Separators typed instead of spaces: "oct+28", "next_tue".
    .replace(/(?<=[\p{L}\d])[+_](?=[\p{L}\d])/gu, " ")
    .replace(
      /\b(?<tens>twenty|thirty)[- ](?<unit>first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/gu,
      (_m, tens: string, unit: string) =>
        `${(tens === "twenty" ? 20 : 30) + (lookup(ORDINAL_WORDS, unit) ?? 0)}th`
    )} `;
  result = result.replace(
    JAPANESE_CLOCK,
    (_m, period: string | undefined, hour: string, half, minute = "0") => {
      // 午前/午後 only on a 12-hour clock: 午後15時 is 15:00.
      const meridiem =
        period && Number(hour) <= 12 ? JAPANESE_MERIDIEMS[period] : "";
      return ` ${hour}:${half ? "30" : minute.padStart(2, "0")}${meridiem} `;
    }
  );
  for (const [pattern, english] of JAPANESE) {
    result = result.replace(pattern, english);
  }
  // German "halb drei" is half past two.
  result = result.replace(GERMAN_HALF, (_m, hour: string) => {
    const value = GERMAN_HOURS[hour] ?? Number(hour);
    return ` ${value === 1 ? 12 : value - 1}:30 `;
  });
  // German compounds: "montagvormittag", "freitagmittag".
  result = result.replace(
    /(?<weekday>montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)(?<dayPart>vormittag|nachmittag|abend|mittag|morgen|fr[üu]h)/gu,
    (_match, weekday: string, part: string) =>
      `${weekday} ${part === "morgen" ? "morning" : part}`
  );
  result = result.replace(/\bel d[íi]a (?<day>\d{1,2})\b/gu, "the $1th");
  result = result.replace(
    FOREIGN_HOUR,
    (match, lead: string | undefined, hour: string, fraction?: string) => {
      const german = lookup(GERMAN_HOURS, hour);
      const isHour =
        lead === "at " || lead === "um " ? german !== undefined : Boolean(lead);
      if (!(isHour || fraction)) {
        return match;
      }
      return `${lead ?? ""}${german ?? lookup(ROMANCE_HOURS, hour)}${fraction ?? ""}`;
    }
  );
  // Spanish quarter and half hours: "a las 8 y media".
  result = result
    .replace(/(?<hour>\d{1,2}) y media\b/gu, "$1:30")
    .replace(/(?<hour>\d{1,2}) y cuarto\b/gu, "$1:15")
    .replace(
      /(?<hour>\d{1,2}) menos cuarto\b/gu,
      (_m, hour: string) => `${Number(hour) === 1 ? 12 : Number(hour) - 1}:45`
    );
  // Portuguese "às 7h30" leaves am/pm implicit, like "às 7:30".
  result = result
    .replace(
      /(?<![\p{L}])às (?<hour>\d{1,2}) *h(?: *(?<minute>\d{2}))?(?![\p{L}\d])/gu,
      (_m, hour: string, minute = "00") => `às ${hour}:${minute}`
    )
    .replace(SPACES, " ");
  result = normalizeAmbiguousWeekdays(withHinglishContext(result));
  // Numeric "um" is a German clock cue with a localized weekday or Uhr.
  result = result.replace(
    /\b(?<weekday>montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag) +um (?=\d)/gu,
    "$1 at "
  );
  for (const [pattern, english] of TRANSLATION_PATTERNS) {
    const translated = result.replace(pattern, english);
    if (translated !== result) {
      result = translated.replace(SPACES, " ");
    }
  }
  return normalizeTimeAmounts(result)
    .replace(LOCAL_OFFSET, "in $1")
    .replace(HINDI_OFFSET, "in $1")
    .replace(WEEKDAY_RANGE, "$1 through $2")
    .replace(ALTERNATE_WEEKDAY, "every other $1")
    .replace(SPACES, " ")
    .trim();
}

const DIGIT_ALIASES = new RegExp(
  `(?:${Object.keys(ALIASES)
    .filter((alias) => DIGIT_LED.test(alias))
    .join("|")})(?![\\p{L}])`,
  "uy"
);
const MERIDIEM = String.raw`\s*(a|p)\.?(?:m\b\.?)?(?![\p{L}])(?!\s+(?:day|week|month|year|time|few|couple|bit)\b)`;
export const APPROXIMATE_CLOCK_CUE = "around|about";
export const CLOCK_CUE = `at|${APPROXIMATE_CLOCK_CUE}|by|before|after|from|between|@`;
export const LOCAL_CLOCK_CUE = "alle|à|um|a las|às|в";
export const DOTTED_DATE_CUE = "il|le|am|den|el|o|a|on";
const CLOCK_LEAD_BEFORE_DOT = new RegExp(
  `(?:^|[\\s,])(?:${CLOCK_CUE})\\s*$`,
  "u"
);
const CLOCK_BEFORE_DOT = /\d(?::\d{2}|\s*[ap]m|h(?:\d{2})?)\s+(?:at\s+)?$/u;
const CLOCK_AFTER_DOT =
  /^\s+(?:(?:at|um|around|about|after|before)\s+)?\d{1,2}(?::\d{2}|\s*[ap]m| *h(?:\d{2})?)(?![\p{L}\d])/u;
const CUED_HOUR_AFTER_DOT = /^\s+(?:at|um)\s+\d{1,2}(?=\s|$)/u;
export const OFFSET_LEAD = "in|within|after";
export const LOCAL_OFFSET_LEAD =
  "daqui a|dans|en|em|dentro de|da|tra|fra|через|بعد";
export const OFFSET_SUFFIX = "later|(?:from|after) (?:now|today)";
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
const LOCAL_OFFSET = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${LOCAL_OFFSET_LEAD}) +(${AMOUNT_WORD}${QUANTITY_RANGE} *${AMOUNT_UNIT})`,
  "gu"
);
const HINDI_OFFSET = new RegExp(
  `(${AMOUNT_WORD} +${AMOUNT_UNIT}) +(?:में|mein|बाद)(?![\\p{L}\\p{M}])`,
  "gu"
);
const DOT_DATE_LEAD = new RegExp(`(?:^| )(?:${DOTTED_DATE_CUE}) +$`, "u");

const DATE_CONTEXT_WORDS = new Set<string>([
  ...MONTHS,
  ...WEEKDAYS,
  "today",
  "tomorrow",
  "yesterday",
  "tonight",
  "morning",
  "afternoon",
  "evening",
  "night",
  "noon",
  "midnight",
]);
const DATE_CONTEXT = new RegExp(
  `\\b(?:${[
    ...DATE_CONTEXT_WORDS,
    ...Object.keys(ALIASES).filter((alias) =>
      DATE_CONTEXT_WORDS.has(ALIASES[alias] ?? "")
    ),
  ].join(
    "|"
  )})\\b|\\b\\d{1,2}/\\d{1,2}\\b|\\b\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}\\b`,
  "u"
);
const DOTTED_CLOCK_ZONE = new RegExp(
  `^ *(?:in )?(?:${[...Object.keys(ZONES), ...Object.keys(CITY_ZONES)].join("|")})\\b`,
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
const LEXEMES: [RegExp, (match: RegExpExecArray) => Token | Token[] | null][] =
  [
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
    // 11/28/2026, 28.11.26, 11-28-2026: US month first unless impossible.
    [
      /(?<first>\d{1,2})(?<separator>[-/.])(?<second>\d{1,2})\2(?<year>\d{4}|\d{2})(?![\d:])/uy,
      (m) => {
        const year = Number(m[4]) + ((m[4] ?? "").length === 2 ? 2000 : 0);
        const [first, second] = [Number(m[1]), Number(m[3])];
        // Dots are European, day first: "11.03.26" is 11 March.
        return first > 12 || (m[2] === "." && second <= 12)
          ? dateToken(first, second, year)
          : dateToken(second, first, year);
      },
    ],
    // 11/3; "3/11" stays month first.
    [
      /(?<first>\d{1,2})\/(?<second>\d{1,2})(?![\d/])/uy,
      (m) => {
        const [first, second] = [Number(m[1]), Number(m[2])];
        return first > 12
          ? dateToken(first, second, null)
          : dateToken(second, first, null);
      },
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
    // 4.30pm, 6.20p
    [
      new RegExp(String.raw`(\d{1,2})\.(\d{2})${MERIDIEM}`, "yu"),
      (m) => timeToken(Number(m[1]), Number(m[2]), m[3]),
    ],
    // 12.03, 3.11., and at 8.30.
    [
      /(?<day>\d{1,2})\.(?<month>\d{1,2})(?<closingDot>\.(?!\d))?(?![\d.])/uy,
      dottedDateOrClock,
    ],
    // 930am, 1130p
    [
      new RegExp(String.raw`(\d{1,2})(\d{2})${MERIDIEM}`, "yu"),
      (m) =>
        Number(m[2]) < 60 ? timeToken(Number(m[1]), Number(m[2]), m[3]) : null,
    ],
    // 4pm, 4 p.m., 4p
    [
      new RegExp(String.raw`(\d{1,2})${MERIDIEM}`, "yu"),
      (m) => timeToken(Number(m[1]), 0, m[2]),
    ],
    // French and Portuguese 24-hour clock: "18 h 30", "7h45", "8h".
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
    // 1st, 22nd, 3rd, 15th
    [
      /(?<ordinal>\d{1,2})(?:st|nd|rd|th)(?![\p{L}])/uy,
      (m) => ({
        digits: m[1] ?? "",
        kind: "number",
        ordinal: true,
        value: Number(m[1]),
      }),
    ],
    [
      /\d+/uy,
      (m) => ({
        digits: m[0],
        kind: "number",
        ordinal: false,
        value: Number(m[0]),
      }),
    ],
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
function wordTokens(raw: string): Token[] {
  const word = raw.replace(POSSESSIVE, "");
  const alias = lookup(ALIASES, raw) ?? lookup(ALIASES, word);
  const canonical = alias ?? correct(word);
  return canonical.split(" ").map((text): Token => ({ kind: "word", text }));
}

const MONTH_NAMES = new Set<string>(MONTHS);
const KNOWN = new Set([
  ...Object.values(ALIASES),
  ...Object.keys(NUMBER_WORDS),
  ...Object.keys(ORDINAL_WORDS),
  ...CORRECTABLE,
  ...MONTHS,
  // Zone words aren't typos of date words ("eastern" isn't "easter").
  ...[...Object.keys(ZONES), ...Object.keys(CITY_ZONES)].flatMap((name) =>
    name.split(" ")
  ),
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
  let best = word;
  let bestDistance = limit + 1;
  for (const candidate of CORRECTIONS) {
    // Typos keep the first letter; otherwise "bridal" would become "friday".
    if (
      candidate[0] !== word[0] ||
      Math.abs(candidate.length - word.length) > limit
    ) {
      continue;
    }
    const distance = editDistance(word, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return lookup(ALIASES, best) ?? best;
}

/** Optimal string alignment distance (Levenshtein plus transpositions). */
function editDistance(a: string, b: string) {
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) {
    const row: number[] = [i];
    for (let j = 1; j <= b.length; j += 1) {
      if (i === 0) {
        row.push(j);
        continue;
      }
      const previous = rows[i - 1] ?? [];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let distance = Math.min(
        (previous[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        distance = Math.min(distance, (rows[i - 2]?.[j - 2] ?? 0) + 1);
      }
      row.push(distance);
    }
    rows.push(row);
  }
  return rows[a.length]?.[b.length] ?? 0;
}

/** Tokens of a date phrase. Unreadable characters are skipped. */
export function tokenize(text: string): Token[] {
  const normalized = normalizeText(text);
  const tokens: Token[] = [];
  let index = 0;
  while (index < normalized.length) {
    if (normalized[index] === " ") {
      index += 1;
      continue;
    }
    let matched = false;
    for (const [pattern, build] of LEXEMES) {
      pattern.lastIndex = index;
      const match = pattern.exec(normalized);
      if (!match) {
        continue;
      }
      const token = build(match);
      if (!token) {
        continue;
      }
      tokens.push(...(Array.isArray(token) ? token : [token]));
      index += match[0].length;
      matched = true;
      break;
    }
    if (!matched) {
      index += 1;
    }
  }
  return tokens;
}
