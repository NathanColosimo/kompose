/**
 * Minutes in a duration phrase: "30 min", "an hour and a half", "1h30",
 * "a couple hours", "forty-five minutes", "1.5 hrs", "2-3 hours". Returns
 * null when the phrase has no duration. Ranges take their lower bound.
 */
import {
  lookup,
  NUMBER_WORDS,
  normalizeDigits,
  normalizeTimeAmounts,
  TIME_UNITS,
  UNIT_WORD_PATTERN,
  UNIT_WORDS,
  VULGAR_FRACTION,
  vulgarFractionValue,
} from "./datetime/lexicon";

export function parseDuration(phrase: string): number | null {
  const tokens = durationTokens(phrase);
  const firstAmount = tokens.findIndex(isDurationAmount);
  const lastAmount = tokens.findLastIndex(isDurationAmount);
  const separator = tokens.findIndex((token, index) => {
    if (index <= firstAmount || index >= lastAmount) {
      return false;
    }
    if (token === "to" || token === "or") {
      return true;
    }
    const left = tokens[index - 1] ?? "";
    const right = tokens[index + 1] ?? "";
    return (
      token === "-" &&
      left !== "a" &&
      left !== "an" &&
      (isDurationAmount(left) || lookup(UNIT_WORDS, left) !== undefined) &&
      isDurationAmount(right)
    );
  });
  if (separator !== -1) {
    const lower = readDuration(tokens.slice(0, separator));
    const upper = readDuration(tokens.slice(separator + 1));
    const unit = upper.firstUnit ?? implicitUnit(lower);
    // "1 day 3 to 4 hours": both alternatives share the day.
    const sharedPrefix =
      lower.pending !== null &&
      lower.lastUnit !== null &&
      lower.lastUnit > unit;
    const upperFallback = sharedPrefix ? unit : (lower.lastUnit ?? undefined);
    const lowerFallback =
      sharedPrefix || lower.lastUnit === null
        ? (upper.firstUnit ?? undefined)
        : undefined;
    const upperMinutes = minutesOf(
      upper,
      upper.lastUnit === null ? upperFallback : undefined
    );
    const bounds = [
      minutesOf(lower, lowerFallback),
      sharedPrefix && upperMinutes !== null
        ? upperMinutes + lower.minutes
        : upperMinutes,
    ].filter((bound) => bound !== null);
    return bounds.length ? toMinutes(Math.min(...bounds)) : null;
  }
  const minutes = minutesOf(readDuration(tokens));
  return minutes === null ? null : toMinutes(minutes);
}

function readDuration(tokens: string[]) {
  const state: State = {
    firstUnit: null,
    lastUnit: null,
    minutes: 0,
    pending: null,
  };
  const clock =
    tokens.length === 1 ? CLOCK_PATTERN.exec(tokens[0] ?? "") : null;
  if (clock) {
    return {
      ...state,
      firstUnit: HOUR,
      lastUnit: 1,
      minutes: Number(clock[1]) * HOUR + Number(clock[2]),
    };
  }
  for (let index = 0; index < tokens.length; index += 1) {
    index = step(state, tokens, index);
  }
  return state;
}

function implicitUnit({ lastUnit, pending }: State) {
  return pending !== null && !Number.isInteger(pending) ? (lastUnit ?? 1) : 1;
}

function minutesOf(state: State, sharedUnit?: number) {
  const { lastUnit, minutes, pending } = state;
  if (pending === null) {
    return lastUnit === null ? null : minutes;
  }
  // "1h 30": a trailing bare amount takes the next smaller unit.
  if (
    sharedUnit ||
    lastUnit === null ||
    lastUnit === HOUR ||
    !Number.isInteger(pending)
  ) {
    return minutes + pending * (sharedUnit ?? implicitUnit(state));
  }
  return minutes;
}

interface State {
  firstUnit: number | null;
  lastUnit: number | null;
  minutes: number;
  /** Most recent bare amount, waiting for its unit. */
  pending: number | null;
}

/** Reads the token at `index`; returns the index of the last token used. */
function step(state: State, tokens: string[], index: number): number {
  const token = tokens[index] ?? "";
  const name = lookup(UNIT_WORDS, token);
  const unit = name ? TIME_UNITS[name].minutes : null;
  if (unit) {
    state.minutes += (state.pending ?? 1) * unit;
    state.pending = null;
    state.firstUnit ??= unit;
    state.lastUnit = unit;
    return index;
  }
  const amount = amountOf(token);
  if (amount !== null && isQuarter(tokens[index + 1])) {
    state.pending = (state.pending ?? 0) + amount / 4;
    return index + 1;
  }
  if (token === "half" || isQuarter(token)) {
    state.pending = (state.pending ?? 0) + (token === "half" ? 0.5 : 0.25);
    return index;
  }
  if (amount === null) {
    return index;
  }
  state.pending = (state.pending ?? 0) + amount;
  return index;
}

const isQuarter = (token: string | undefined) =>
  token === "quarter" || token === "quarters";

const HOUR = TIME_UNITS.hour.minutes;

const WHITESPACE_RUN = /\s+/gu;
const WHITESPACE_PATTERN = /\s+/u;
/** "2 1/2", "3/4": a whole number and a half, third or quarter. */
const FRACTION =
  /(?:(?<![\d/.])(?<whole>\d+)\s+)?(?<![\d/.])(?<numerator>[1-3])\/(?<denominator>[2-4])(?![\d/])/gu;
const CLOCK_PATTERN = /^(?<hours>\d{1,2}):(?<minutes>\d{2})$/u;
const NUMBER_PATTERN = /^(?:\d+|\d*\.\d+)$/u;
const MIXED_FRACTION = new RegExp(`(\\d*)(${VULGAR_FRACTION})`, "gu");
const UNIT_FIRST = new RegExp(
  `\\b(${UNIT_WORD_PATTERN}) +на +([\\s\\S]+)`,
  "u"
);
const UNIT_HYPHEN = new RegExp(
  ` *[-‑–—] *(?=(?:${UNIT_WORD_PATTERN})\\b)`,
  "gu"
);
function isDurationAmount(token: string): boolean {
  return (
    amountOf(token) !== null ||
    CLOCK_PATTERN.test(token) ||
    token === "a" ||
    token === "an" ||
    token === "half" ||
    isQuarter(token)
  );
}

function amountOf(token: string): number | null {
  if (token === "a" || token === "an") {
    return null;
  }
  if (NUMBER_PATTERN.test(token)) {
    return Number(token);
  }
  return lookup(NUMBER_WORDS, token) ?? null;
}

/**
 * Lowercase, split numbers from units ("1h30m" → "1 h 30 m"), drop filler
 * words, and turn "½", fractions and hyphenated number words into plain
 * tokens.
 */
function durationTokens(phrase: string) {
  return normalizeTimeAmounts(normalizeDigits(phrase).toLowerCase())
    .replace(WHITESPACE_RUN, " ")
    .replace(UNIT_FIRST, "$2 $1")
    .replace(/\bor\s+so\b/gu, " ")
    .replace(MIXED_FRACTION, (_match, whole: string, glyph: string) =>
      String(Number(whole) + vulgarFractionValue(glyph))
    )
    .replace(FRACTION, decimal)
    .replace(/(?<digit>\d)(?<letter>[a-z])/gu, "$1 $2")
    .replace(/(?<letter>[a-z])(?<digit>\d)/gu, "$1 $2")
    .replace(
      /\b(?<tens>twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?<unit>one|two|three|four|five|six|seven|eight|nine)\b/gu,
      "$1 $2"
    )
    .replace(/(?<=\p{L})-(?=quarters?\b)/gu, " ")
    .replace(UNIT_HYPHEN, " ")
    .replace(/[-–—〜～]/gu, " - ")
    .replace(/[^a-z0-9. :\s-]/gu, " ")
    .split(WHITESPACE_PATTERN)
    .filter((word) => word && !FILLER.has(word));
}

/** A fraction as a decimal: "2 1/2" → "2.5". */
function decimal(
  match: string,
  whole: string | undefined,
  top: string,
  bottom: string
) {
  return Number(top) < Number(bottom)
    ? String(Number(whole ?? 0) + Number(top) / Number(bottom))
    : match;
}

const FILLER = new Set([
  "about",
  "almost",
  "approx",
  "approximately",
  "around",
  "for",
  "just",
  "like",
  "maybe",
  "of",
  "roughly",
  "so",
  "takes",
]);

function toMinutes(minutes: number) {
  const rounded = Math.round(minutes);
  return rounded > 0 ? rounded : null;
}
