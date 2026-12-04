/**
 * Date phrases → dates: "tmrw 3", "every other mon starting nov 3",
 * "quarter to five", "9am PT".
 */
import type { Temporal } from "temporal-polyfill";
import type { Phrase } from "./datetime/grammar";
import { parsePhrase } from "./datetime/grammar";
import { resolvePhrase } from "./datetime/resolve";
import { tokenize } from "./datetime/tokens";

/**
 * The first occurrence of a date phrase (a repeat's first date), or null
 * when it names no date or time. `repeating` reads bare weekdays as a
 * schedule ("mon wed fri").
 */
export function resolveWhen(
  input: string | Phrase,
  {
    now,
    repeating = false,
    repeatCutoff,
  }: {
    now: Temporal.ZonedDateTime;
    repeating?: boolean;
    /** A per-occurrence deadline can expire an otherwise untimed occurrence. */
    repeatCutoff?: Temporal.PlainTime | null;
  }
) {
  return resolvePhrase(
    typeof input === "string" ? parsePhrase(tokenize(input), repeating) : input,
    now,
    repeatCutoff
  );
}

/** Whether a phrase gives only a time of day ("4pm", "17h", "half nine"). */
export function isClockOnly(phrase: Phrase): boolean {
  return (
    (phrase.time !== null || phrase.part !== null || phrase.noTime) &&
    phrase.day === null &&
    phrase.repeat === null &&
    phrase.start === null
  );
}

export function readWhen(text: string) {
  const tokens = tokenize(text);
  return { text, tokens, phrase: parsePhrase(tokens) };
}
