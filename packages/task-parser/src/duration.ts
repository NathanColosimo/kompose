import {
  lookup,
  NUMBER_WORDS,
  TIME_UNITS,
  UNIT_WORD_PATTERN,
  UNIT_WORDS,
  VULGAR_FRACTION,
  vulgarFractionValue,
} from "./datetime/lexicon";

const HOUR = TIME_UNITS.hour.minutes;
const CLOCK = /^(?<hours>\d{1,2}):(?<minutes>\d{2})$/u;
const NUMBER = /^(?:\d+|\d*\.\d+)$/u;
const MIXED_FRACTION = new RegExp(`(\\d*)(${VULGAR_FRACTION})`, "gu");
const FRACTION =
  /(?:(?<![\d/.])(?<whole>\d+)\s+)?(?<![\d/.])(?<numerator>[1-3])\/(?<denominator>[2-4])(?![\d/])/gu;
const UNIT_HYPHEN = new RegExp(
  ` *[-‑–—] *(?=(?:${UNIT_WORD_PATTERN})\\b)`,
  "gu"
);
const TOKEN_SEPARATOR = /[^a-z0-9.:-]+/u;
const FILLER =
  /^(?:about|almost|approx|approximately|around|for|just|like|maybe|of|roughly|so|takes)?$/u;

function durationTokens(phrase: string) {
  return phrase
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/\bor so\b/gu, " ")
    .replace(MIXED_FRACTION, (_match, whole: string, glyph: string) =>
      String(Number(whole) + vulgarFractionValue(glyph))
    )
    .replace(FRACTION, (match, whole: string, top: string, bottom: string) =>
      Number(top) < Number(bottom)
        ? String(Number(whole ?? 0) + Number(top) / Number(bottom))
        : match
    )
    .replace(/(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/gu, " ")
    .replace(
      /\b(?<tens>twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?<ones>one|two|three|four|five|six|seven|eight|nine)\b/gu,
      "$1 $2"
    )
    .replace(/(?<=\p{L})-(?=quarters?\b)/gu, " ")
    .replace(UNIT_HYPHEN, " ")
    .replace(/[-–—]/gu, " - ")
    .split(TOKEN_SEPARATOR)
    .filter((token) => !FILLER.test(token));
}

function amountOf(token: string) {
  if (token === "a" || token === "an") {
    return null;
  }
  return NUMBER.test(token)
    ? Number(token)
    : (lookup(NUMBER_WORDS, token) ?? null);
}

function isQuarter(token: string | undefined) {
  return token === "quarter" || token === "quarters";
}

function isAmount(token: string) {
  return (
    amountOf(token) !== null ||
    CLOCK.test(token) ||
    token === "a" ||
    token === "an" ||
    token === "half" ||
    isQuarter(token)
  );
}

function rangeSeparator(tokens: string[]) {
  const first = tokens.findIndex(isAmount);
  const last = tokens.findLastIndex(isAmount);
  for (let index = first + 1; index < last; index += 1) {
    const token = tokens[index];
    if (token === "to" || token === "or") {
      return index;
    }
    const left = tokens[index - 1] ?? "";
    if (
      token === "-" &&
      left !== "a" &&
      left !== "an" &&
      (isAmount(left) || lookup(UNIT_WORDS, left)) &&
      isAmount(tokens[index + 1] ?? "")
    ) {
      return index;
    }
  }
  return -1;
}

function readDuration(tokens: string[]) {
  const clock = tokens.length === 1 && CLOCK.exec(tokens[0] ?? "");
  if (clock) {
    return {
      firstUnit: HOUR,
      lastUnit: 1,
      minutes: Number(clock[1]) * HOUR + Number(clock[2]),
      pending: null,
    };
  }
  let firstUnit = 0;
  let lastUnit = 0;
  let minutes = 0;
  let pending: number | null = null;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    const name = lookup(UNIT_WORDS, token);
    const unit = name && TIME_UNITS[name].minutes;
    if (unit) {
      minutes += (pending ?? 1) * unit;
      pending = null;
      firstUnit ||= unit;
      lastUnit = unit;
      continue;
    }
    const amount = amountOf(token);
    if (amount !== null && isQuarter(tokens[index + 1])) {
      pending = (pending ?? 0) + amount / 4;
      index += 1;
      continue;
    }
    const value = amount ?? fractionOf(token);
    if (value !== null) {
      pending = (pending ?? 0) + value;
    }
  }
  return { firstUnit, lastUnit, minutes, pending };
}

function fractionOf(token: string) {
  if (token === "half") {
    return 0.5;
  }
  return isQuarter(token) ? 0.25 : null;
}

function implicitUnit({ lastUnit, pending }: ReturnType<typeof readDuration>) {
  return pending !== null && !Number.isInteger(pending) ? lastUnit || 1 : 1;
}

function minutesOf(state: ReturnType<typeof readDuration>, unit = 0) {
  const { lastUnit, minutes, pending } = state;
  if (pending === null) {
    return lastUnit ? minutes : null;
  }
  // A trailing bare integer adds minutes in "1h 30".
  if (unit || !lastUnit || lastUnit === HOUR || !Number.isInteger(pending)) {
    return minutes + pending * (unit || implicitUnit(state));
  }
  return minutes;
}

function rangeMinutes(tokens: string[], separator: number) {
  const lower = readDuration(tokens.slice(0, separator));
  const upper = readDuration(tokens.slice(separator + 1));
  const unit = upper.firstUnit || implicitUnit(lower);
  // "1 day 3 to 4 hours": both alternatives share the day.
  const sharedPrefix = lower.pending !== null && lower.lastUnit > unit;
  const low = minutesOf(
    lower,
    sharedPrefix || !lower.lastUnit ? upper.firstUnit : 0
  );
  const upperFallback = sharedPrefix ? unit : lower.lastUnit;
  const high = minutesOf(upper, upper.lastUnit ? 0 : upperFallback);
  if (low === null) {
    return high;
  }
  return high === null
    ? low
    : Math.min(low, high + (sharedPrefix ? lower.minutes : 0));
}

/** Minutes in a duration phrase. Ranges take their lower bound. */
export function parseDuration(phrase: string): number | null {
  if (!phrase) {
    return null;
  }
  const tokens = durationTokens(phrase);
  const separator = rangeSeparator(tokens);
  const minutes = Math.round(
    (separator === -1
      ? minutesOf(readDuration(tokens))
      : rangeMinutes(tokens, separator)) ?? 0
  );
  return minutes > 0 ? minutes : null;
}
