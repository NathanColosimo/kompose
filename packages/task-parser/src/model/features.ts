/**
 * Model inputs for (text, tag list). Mirrors training/model/features.py;
 * src/model/features.parity.test.ts checks the two produce the same inputs.
 */
import type { Span } from "../spans";
import type { WordPiece } from "./tokenizer";

const LABELS = ["T", "D", "S", "U", "R", "M", "G", "F"] as const;
// BIO numbering from training: O = 0, then consecutive B/I pairs.
const TAG_COUNT = 1 + 2 * LABELS.length;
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
const URL_CHAR = '[^ \\t\\n\\r\\f\\v<>"]';
const LINK_PATTERN = new RegExp(
  `(?:https?://|www\\.)${URL_CHAR}+|\\b[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})\\b(?:/${URL_CHAR}*)?`,
  "giu"
);
const TRAILING_LINK_PUNCT = /[.,;:!?)\]'"]+$/u;
// Plain arrows separate links. An explicit emoji selector survives in the
// source even when the tokenizer dropped it from the piece.
const SEPARATOR =
  /^[\p{P}\p{Sm}\u2190-\u21ff\u2794\u2798-\u27af\u27b1-\u27be\u2b00-\u2b11]+$/u;
// A suffix attached to a word ("C++", "5%") belongs to the task.
const ATTACHED = /[\p{L}\p{M}\p{N}][\p{P}\p{S}]+$/u;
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
  /** UTF-16 range in the text, or [-1, -1] for specials and tag tokens. */
  offsets: [number, number][];
  overlap: number[];
  segments: number[];
  shapes: number[];
  spaced: number[];
  specials: number[];
  tagPositions: number[];
  /** Original UTF-16 bounds up to the next link, even after it is dismissed. */
  unread?: Readonly<{ cutoff: number; linkStart: number }>;
}

function findLinks(text: string): [number, number][] {
  const links: [number, number][] = [];
  for (const match of text.matchAll(LINK_PATTERN)) {
    const start = match.index;
    // An email's domain isn't a link.
    if (text[start - 1] !== "@") {
      const link = match[0].replace(TRAILING_LINK_PUNCT, "");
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

/**
 * Model inputs for a text and the user's tags, appended after the text.
 * Mirrors `Featurizer.encode` in training/model/features.py.
 */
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
  const tagWords = wordsOf(tagList.join(" "));
  const textWords = wordsOf(text.replace(LINK_PATTERN, " "));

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
      (segment === 0 ? tagWords : textWords).has(word.toLowerCase()) ? 1 : 0
    );
    out.offsets.push(segment === 0 ? [start, end] : [-1, -1]);
  };

  add(-1, CLS, -1, -1, 0, text);
  let cursor = 0;
  let count = 0;
  let unread: Encoded["unread"];
  for (const [linkStart, linkEnd] of [
    ...out.links,
    [text.length, text.length] as [number, number],
  ]) {
    const gap = text.slice(cursor, linkStart);
    const pieces = tokenizer.encode(gap);
    const extra = pieces.splice(MAX_TEXT_TOKENS - count);
    for (const piece of pieces) {
      add(piece.id, 0, piece.start + cursor, piece.end + cursor, 0, text);
      count += 1;
    }
    // Later links still have spans. Keep looking for text between them.
    if (count === MAX_TEXT_TOKENS) {
      const first = extra[0] ?? { end: 0, wordStart: gap.length };
      unread ??= { cutoff: cursor + first.wordStart, linkStart };
      const attached = ATTACHED.test(
        gap.slice(0, first.end).replace(TRAILING_LINK_PUNCT, "")
      );
      if (
        attached ||
        extra.some(
          ({ start, end }) =>
            gap[end] === "\ufe0f" || !SEPARATOR.test(gap.slice(start, end))
        )
      ) {
        out.unread = unread;
        break;
      }
    } else if (linkStart < linkEnd) {
      add(-1, URL, linkStart, linkEnd, 0, text);
      count += 1;
    }
    cursor = linkEnd;
  }
  add(-1, SEP, -1, -1, 0, text);
  // Each tag: [TAG] and its word pieces.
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
  encoded.offsets.forEach(([start], position) => {
    if (start < 0 || encoded.specials[position] === URL) {
      return;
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
  });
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
  encoded.offsets.forEach(([start, end], index) => {
    const tag = predictions[index] ?? 0;
    if (start < 0 || encoded.specials[index] === URL || tag === 0) {
      return;
    }
    const label = LABELS[Math.floor((tag - 1) / 2)];
    if (!label) {
      return;
    }
    const last = spans.at(-1);
    const continuing =
      last !== undefined &&
      last.label === label &&
      lastToken === index - 1 &&
      (tag % 2 === 0 || (start === last.end && !encoded.spaced[index]));
    if (continuing) {
      last.end = end;
      last.text = text.slice(last.start, end);
    } else {
      spans.push({ end, label, start, text: text.slice(start, end) });
    }
    lastToken = index;
  });
  for (const [start, end] of encoded.links) {
    spans.push({ end, label: "L", start, text: text.slice(start, end) });
  }
  return spans.sort((a, b) => a.start - b.start);
}
