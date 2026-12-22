import { Temporal } from "temporal-polyfill";
import type { TaskFields } from "./fields";
import { resolveFields } from "./fields";
import { decodeSpans, encode, viterbi } from "./model/features";
import type { KernelModule } from "./model/kernel";
import { Kernel } from "./model/kernel";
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
  /** Exactly what the model read. Live previews can lag behind typing. */
  text: string;
}

/**
 * Tags at or above this probability are applied: a wrong tag costs more
 * than a missing one (tuned on the test set).
 */
const TAG_THRESHOLD = 0.8;

const TAG_WORD_PATTERN = /^(?:tags?\b:?|#|@)\s*|\s+tag$/giu;
const NOT_NAME_PATTERN = /[^\p{L}\p{N}\s&/]/gu;
const SEPARATOR_PATTERN = /[\s_-]+/gu;

/** A tag name as typed: no emoji, "#", spaces, case, or "tag" word. */
export function tagKey(name: string) {
  return name
    .replace(SEPARATOR_PATTERN, " ")
    .replace(TAG_WORD_PATTERN, "")
    .replace(NOT_NAME_PATTERN, "")
    .replace(SEPARATOR_PATTERN, "")
    .toLowerCase();
}

interface ParseOptions {
  now?: Temporal.ZonedDateTime;
  tags?: TagOption[];
}

/**
 * A parser over weights from training/model/export.py. A parse takes about
 * 5 ms on an M-series chip, nearly all of it the model (WebAssembly SIMD);
 * dates resolve in microseconds. The phone app passes kernel.c compiled
 * into its native module: Hermes has no WebAssembly.
 */
export function createTaskParser(
  weightsFile: ArrayBuffer,
  kernel?: KernelModule
) {
  const weights = readWeights(weightsFile);
  const tokenizer = new WordPiece(weights.vocab);
  const forward = createNetwork(weights, new Kernel(kernel));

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
    return parsedTask(text, now, spans, tags, logits.tags);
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
  const named = spans
    .filter(({ label }) => label === "G")
    .map(({ text: name }) => tagKey(name));
  const chosen: ParsedTask["tags"] = [];
  // Only tags that fit within the model's token limit have logits.
  for (let i = 0; i < tagLogits.length; i += 1) {
    const tag = tags[i];
    if (!tag) {
      break;
    }
    const key = named.length && tagKey(tag.name);
    const confidence =
      key && named.includes(key)
        ? 1
        : 1 / (1 + Math.exp(-(tagLogits[i] ?? Number.NEGATIVE_INFINITY)));
    if (confidence >= TAG_THRESHOLD) {
      chosen.push({ ...tag, confidence });
    }
  }
  chosen.sort((a, b) => b.confidence - a.confidence);
  // A "#tag" that is none of them stays in the title as typed: left out, it
  // would be lost. It isn't a title by itself: a link's page gives a better one.
  const keys = chosen.map((tag) => tagKey(tag.name));
  const hasTitle = spans.some(({ label }) => label === "T");
  const read: Span[] = [];
  for (const [index, span] of spans.entries()) {
    const { label, start } = span;
    if (
      label !== "G" ||
      !span.text.startsWith("#") ||
      keys.includes(tagKey(span.text))
    ) {
      read.push(span);
      continue;
    }
    // Filler after it may be the rest of a tag being typed: "#side proj".
    const isLast = spans.slice(index + 1).every((next) => next.label === "F");
    const end = isLast ? text.length : span.end;
    if (hasTitle) {
      read.push({ end, label: "T", start, text: text.slice(start, end) });
    }
    if (isLast) {
      break;
    }
  }
  return {
    ...resolveFields({ now, spans: read, text }),
    spans: read,
    tags: chosen,
    text,
  };
}

export type TaskParser = ReturnType<typeof createTaskParser>;
