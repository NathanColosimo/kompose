/**
 * Mirrors `Featurizer.encode` in training/model/features.py.
 * features.parity.test.ts checks the two produce the same inputs.
 */
import { toLink } from "../fields";
import type { Span } from "../spans";
import { BIO_LABELS } from "../spans";
import type { WordPiece } from "./tokenizer";

// BIO numbering from training: O = 0, then consecutive B/I pairs.
const TAG_COUNT = 1 + 2 * BIO_LABELS.length;
/** Special token ids: [PAD] 0, [CLS] 1, [SEP] 2, [URL] 3, [TAG] 4. */
const CLS = 1;
const SEP = 2;
const URL = 3;
const TAG = 4;
// Shape ids are in training/model/features.py order.
const [SPECIAL, LOWER, TITLE, UPPER, DIGIT, MIXED, PUNCT, OTHER] = [
  0, 1, 2, 3, 4, 5, 6, 7,
] as const;

const MAX_TEXT_TOKENS = 128;
const MAX_TOKENS = 256;
const MAX_TAG_PIECES = 8;

const TLDS =
  "com|org|net|io|dev|so|co|app|ai|me|ly|gg|tv|edu|gov|us|uk|ca|de|fr|jp|au|xyz|info|biz|link|page|site|tech|example|cloud|email|fm|to|sh|is|it|nz|in";
const URL_CHAR = '[^\\s<>"]';
const LINK_PATTERN = new RegExp(
  `(?:https?://|www\\.)${URL_CHAR}+|\\b[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})\\b(?:/${URL_CHAR}*)?`,
  "giu"
);
const TRAILING_LINK_PUNCT = /[.,;:!?)\]']+$/u;
const WHITESPACE = /^\s$/u;
const HAS_DIGIT = /\p{Nd}/u;
const ALL_DIGITS = /^\p{Nd}+$/u;
const LETTER = /\p{L}/gu;
const UPPERCASE = /^\p{Lu}+$/u;
const PUNCT_OR_SYMBOL = /^[\p{P}\p{S}]+$/u;
const WORD = /[\p{L}\p{N}_]{2,}/gu;

export interface Encoded {
  ids: number[];
  links: [number, number][];
  /** Text tokens, including [URL], have UTF-16 ranges. [CLS], [SEP] and tags use [-1, -1]. */
  offsets: [number, number][];
  overlap: number[];
  segments: number[];
  shapes: number[];
  spaced: number[];
  specials: number[];
  tagPositions: number[];
}

function findLinks(text: string): [number, number][] {
  const links: [number, number][] = [];
  for (const match of text.matchAll(LINK_PATTERN)) {
    const start = match.index;
    // An email's domain isn't a link.
    if (text[start - 1] !== "@") {
      const raw = match[0];
      const trimmed = raw.replace(TRAILING_LINK_PUNCT, "");
      // What's cut off can be part of the address ("https://[::1]").
      const link = trimmed === raw || toLink(trimmed) ? trimmed : raw;
      links.push([start, start + link.length]);
    }
  }
  return links;
}

function shape(word: string): number {
  if (HAS_DIGIT.test(word)) {
    return ALL_DIGITS.test(word) ? DIGIT : MIXED;
  }
  const letters = word.match(LETTER);
  if (!letters) {
    return PUNCT_OR_SYMBOL.test(word) ? PUNCT : OTHER;
  }
  if (UPPERCASE.test(letters.join(""))) {
    return letters.length > 1 ? UPPER : TITLE;
  }
  return UPPERCASE.test(letters[0] ?? "") ? TITLE : LOWER;
}

/** Lowercased words of 2+ characters (letters, numbers, underscore). */
function wordsOf(text: string) {
  return new Set(text.match(WORD)?.map((word) => word.toLowerCase()));
}

/** Model inputs for a text and the user's tags, appended after the text. */
export function encode(
  tokenizer: WordPiece,
  text: string,
  tagList: string[]
): Encoded {
  const out: Encoded = {
    ids: [],
    links: findLinks(text),
    offsets: [],
    overlap: [],
    segments: [],
    shapes: [],
    spaced: [],
    specials: [],
    tagPositions: [],
  };
  const wordsInOtherSegment = tagList.length
    ? [wordsOf(tagList.join(" ")), wordsOf(text.replace(LINK_PATTERN, " "))]
    : [];

  /** One token of `source` (the text, segment 0, or a tag, segment 1). */
  const add = (
    id: number,
    special: number,
    start: number,
    end: number,
    segment: number,
    source: string
  ) => {
    const word = start >= 0 ? source.slice(start, end) : "";
    out.ids.push(id);
    out.specials.push(special);
    out.shapes.push(special ? SPECIAL : shape(word));
    out.segments.push(segment);
    out.spaced.push(
      start > 0 && WHITESPACE.test(source[start - 1] ?? "") ? 1 : 0
    );
    out.overlap.push(
      wordsInOtherSegment[segment]?.has(word.toLowerCase()) ? 1 : 0
    );
    out.offsets.push(segment === 0 ? [start, end] : [-1, -1]);
  };

  add(-1, CLS, -1, -1, 0, text);
  let cursor = 0;
  let count = 0;
  for (const [linkStart, linkEnd] of [
    ...out.links,
    [text.length, text.length] as [number, number],
  ]) {
    for (const piece of tokenizer.encode(text.slice(cursor, linkStart))) {
      if (count >= MAX_TEXT_TOKENS) {
        break;
      }
      add(piece.id, 0, piece.start + cursor, piece.end + cursor, 0, text);
      count += 1;
    }
    if (linkStart < linkEnd && count < MAX_TEXT_TOKENS) {
      add(-1, URL, linkStart, linkEnd, 0, text);
      count += 1;
    }
    if (count === MAX_TEXT_TOKENS) {
      break;
    }
    cursor = linkEnd;
  }
  add(-1, SEP, -1, -1, 0, text);
  for (const tag of tagList) {
    if (out.ids.length >= MAX_TOKENS - 1) {
      break;
    }
    out.tagPositions.push(out.ids.length);
    add(-1, TAG, -1, -1, 1, tag);
    for (const piece of tokenizer.encode(tag).slice(0, MAX_TAG_PIECES)) {
      if (out.ids.length >= MAX_TOKENS) {
        break;
      }
      add(piece.id, 0, piece.start, piece.end, 1, tag);
    }
  }
  return out;
}

/** Best valid BIO sequence, with specials, links and tag tokens left at O. */
export function viterbi(encoded: Encoded, logits: Float32Array): number[] {
  const result = encoded.ids.map(() => 0);
  const positions: number[] = [];
  const back = new Uint8Array(encoded.ids.length * TAG_COUNT);
  let best = new Float64Array(TAG_COUNT).fill(Number.NEGATIVE_INFINITY);
  let next = new Float64Array(TAG_COUNT);
  let last = 0; // Virtual O before the first text token.
  best[last] = 0;
  for (const [position, [start]] of encoded.offsets.entries()) {
    if (start < 0 || encoded.specials[position] === URL) {
      continue;
    }
    positions.push(position);
    const offset = position * TAG_COUNT;
    // Log-softmax subtracts the same constant from every path at this position.
    let bestTag = 0;
    for (let tag = 0; tag < TAG_COUNT; tag += 1) {
      // I-X can only follow the previous B-X or I-X. O and B-X can follow any tag.
      let from = last;
      if (tag > 0 && tag % 2 === 0) {
        from =
          (best[tag] as number) > (best[tag - 1] as number) ? tag : tag - 1;
      }
      back[offset + tag] = from;
      next[tag] = (best[from] as number) + (logits[offset + tag] as number);
      if ((next[tag] as number) > (next[bestTag] as number)) {
        bestTag = tag;
      }
    }
    const previous = best;
    best = next;
    next = previous;
    last = bestTag;
  }
  for (let i = positions.length - 1; i >= 0; i -= 1) {
    const position = positions[i] as number;
    result[position] = last;
    last = back[position * TAG_COUNT + last] as number;
  }
  return result;
}

/** Merge per-token BIO predictions into spans of `text`, plus links. */
export function decodeSpans(
  encoded: Encoded,
  predictions: number[],
  text: string
): Span[] {
  const spans: Span[] = [];
  let lastToken = -1;
  for (const [index, [start, end]] of encoded.offsets.entries()) {
    const tag = predictions[index] ?? 0;
    if (start < 0 || encoded.specials[index] === URL || tag === 0) {
      continue;
    }
    const label = BIO_LABELS[Math.floor((tag - 1) / 2)];
    if (!label) {
      continue;
    }
    const last = spans.at(-1);
    // WordPiece offsets never include trailing whitespace.
    const continuing =
      last !== undefined &&
      last.label === label &&
      lastToken === index - 1 &&
      (tag % 2 === 0 || start === last.end);
    if (continuing) {
      last.end = end;
      last.text = text.slice(last.start, end);
    } else {
      spans.push({ end, label, start, text: text.slice(start, end) });
    }
    lastToken = index;
  }
  // When the model stops before the text does, all that follows the last title
  // or note it read carries that on, around the links, so no words are lost.
  const last = spans.findLast(({ label }) => label === "T" || label === "D");
  const read = encoded.offsets.filter(([start]) => start >= 0);
  const stop = read[MAX_TEXT_TOKENS - 1]?.[1];
  if (last && stop !== undefined && text.slice(stop).trim()) {
    let from = last.end;
    for (const [start, end] of [
      ...encoded.links,
      [text.length, text.length] as const,
    ]) {
      const words = text.slice(from, start).trimEnd();
      if (words) {
        const to = from + words.length;
        spans.push({ end: to, label: last.label, start: from, text: words });
      }
      from = Math.max(from, end);
    }
  }
  for (const [start, end] of encoded.links) {
    const link = text.slice(start, end);
    spans.push({ end, label: toLink(link) ? "L" : "T", start, text: link });
  }
  return spans.sort((a, b) => a.start - b.start);
}
