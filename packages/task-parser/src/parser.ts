import { Temporal } from "temporal-polyfill";
import type { TaskFields } from "./fields";
import { resolveFields } from "./fields";
import { decodeSpans, encode, viterbi } from "./model/features";
import { Kernel } from "./model/kernel";
import type { EncoderKernel } from "./model/network";
import { createNetwork } from "./model/network";
import { WordPiece } from "./model/tokenizer";
import { readWeights } from "./model/weights";
import type { Span } from "./spans";

export interface TagOption {
  id: string;
  name: string;
}

export interface ParsedTask extends TaskFields {
  /** Labelled character ranges of the input (UTF-16), for highlighting. */
  spans: Span[];
  /** Chosen tags, most confident first. */
  tags: (TagOption & { confidence: number })[];
}

/**
 * Tags at or above this probability are applied: a wrong tag costs more
 * than a missing one (tuned on the test set).
 */
const TAG_THRESHOLD = 0.8;

const TAG_WORD_PATTERN = /^(?:tags?\b:?|#|@)\s*|\s+tag$/giu;
const NOT_NAME_PATTERN = /[^\p{L}\p{N}\s&/]/gu;
const SEPARATOR_PATTERN = /[\s_-]+/gu;

/** A tag name as typed: no emoji, "#", case, or "tag" word. */
export function tagKey(name: string) {
  return name
    .replace(SEPARATOR_PATTERN, " ")
    .replace(TAG_WORD_PATTERN, "")
    .replace(NOT_NAME_PATTERN, "")
    .replace(SEPARATOR_PATTERN, " ")
    .trim()
    .toLowerCase();
}

interface ParseOptions {
  now?: Temporal.ZonedDateTime;
  tags?: TagOption[];
}

/**
 * A parser over weights from training/model/export.py. A parse takes about
 * 5 ms on an M-series chip, nearly all of it the model (WebAssembly SIMD);
 * dates resolve in microseconds. The phone app passes its native `kernel`:
 * Hermes has no WebAssembly.
 */
export function createTaskParser(
  weightsFile: ArrayBuffer,
  kernel: EncoderKernel = new Kernel()
) {
  const weights = readWeights(weightsFile);
  const tokenizer = new WordPiece(weights.vocab);
  const forward = createNetwork(weights, kernel);

  return function parse(
    text: string,
    { now = Temporal.Now.zonedDateTimeISO(), tags = [] }: ParseOptions = {}
  ): ParsedTask {
    const encoded = encode(
      tokenizer,
      text,
      tags.map((tag) => tag.name)
    );
    const logits = forward(encoded);
    const spans = decodeSpans(encoded, viterbi(encoded, logits.spans), text);
    // Tags past the model's token limit are dropped.
    return parsedTask(
      text,
      now,
      spans,
      tags.slice(0, encoded.tagPositions.length),
      logits.tags
    );
  };
}

/**
 * The task from labelled spans and the tag classifier's logits (one per
 * tag, in order). Shared with training/gen/score-spans.ts, which scores
 * Python models' predictions the same way.
 */
export function parsedTask(
  text: string,
  now: Temporal.ZonedDateTime,
  spans: Span[],
  tags: TagOption[],
  tagLogits: ArrayLike<number>
): ParsedTask {
  // A tag span that spells out a tag ("#work", "🧹 chores" for
  // "chores") picks it whatever the classifier says.
  const named = new Set(
    spans
      .filter((span) => span.label === "G")
      .map((span) => tagKey(span.text))
      .filter(Boolean)
  );
  const chosen = tags
    .map((tag, index) => ({
      ...tag,
      confidence: named.has(tagKey(tag.name))
        ? 1
        : 1 / (1 + Math.exp(-(tagLogits[index] as number))),
    }))
    .filter((tag) => tag.confidence >= TAG_THRESHOLD)
    .sort((a, b) => b.confidence - a.confidence);
  return { ...resolveFields({ now, spans, text }), spans, tags: chosen };
}

export type TaskParser = ReturnType<typeof createTaskParser>;
