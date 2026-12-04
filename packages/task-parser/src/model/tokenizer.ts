/**
 * BERT-style WordPiece tokenizer matching Hugging Face `tokenizers` with
 * BertNormalizer (clean text, CJK spacing, lowercase + strip accents) and
 * BertPreTokenizer. Offsets are UTF-16 indices into the original text.
 * tokenizer.parity.test.ts checks this against the Python tokenizer.
 */

interface Piece {
  end: number;
  id: number;
  start: number;
}

const MAX_WORD_CHARS = 100;
const COMBINING_MARK = /\p{Mn}/u;
const CONTROL = /[\p{Cc}\p{Cf}]/u;
const WHITESPACE = /\s/u;
// BertPreTokenizer includes ASCII symbols along with Unicode punctuation.
const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;
const CJK =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2f800}-\u{2fa1f}]/u;

/** A normalized character and the UTF-16 range it came from. */
interface Char {
  end: number;
  start: number;
  text: string;
}

/** Chars BertNormalizer removes: NUL, U+FFFD and controls other than \t \n \r. */
function isDropped(char: string) {
  const cp = char.codePointAt(0);
  return (
    cp === 0 ||
    cp === 0xff_fd ||
    (char !== "\t" && char !== "\n" && char !== "\r" && CONTROL.test(char))
  );
}

/**
 * Normalize like BertNormalizer and split into words like
 * BertPreTokenizer: on whitespace, with each punctuation char and CJK
 * ideograph a word of its own.
 */
function splitWords(text: string): Char[][] {
  const words: Char[][] = [];
  let current: Char[] = [];
  /** Ends the current word; `alone` becomes a word of its own. */
  const split = (alone?: Char) => {
    if (current.length > 0) {
      words.push(current);
    }
    current = [];
    if (alone) {
      words.push([alone]);
    }
  };
  let index = 0;
  for (const char of text) {
    const start = index;
    index += char.length;
    if (isDropped(char)) {
      continue;
    }
    if (WHITESPACE.test(char)) {
      split();
    } else if (CJK.test(char)) {
      split({ end: index, start, text: char });
    } else {
      // Lowercase, then strip accents (NFD without combining marks).
      for (const part of char.toLowerCase().normalize("NFD")) {
        const normalized = { end: index, start, text: part };
        if (PUNCTUATION.test(part)) {
          split(normalized);
        } else if (!COMBINING_MARK.test(part)) {
          current.push(normalized);
        }
      }
    }
  }
  split();
  return words;
}

export class WordPiece {
  readonly #vocab: Map<string, number>;
  readonly #unk: number;

  constructor(vocab: string[]) {
    this.#vocab = new Map(vocab.map((token, id) => [token, id]));
    this.#unk = this.#vocab.get("[UNK]") ?? 1;
  }

  encode(text: string): Piece[] {
    return splitWords(text).flatMap((word) => this.#word(word));
  }

  #word(word: Char[]): Piece[] {
    const start = word[0]?.start ?? 0;
    const end = word.at(-1)?.end ?? start;
    // Each char is one code point, as the Rust implementation counts.
    if (word.length > MAX_WORD_CHARS) {
      return [{ end, id: this.#unk, start }];
    }
    const pieces: Piece[] = [];
    let remaining = word.map((char) => char.text).join("");
    for (let from = 0; from < word.length; ) {
      let candidate = remaining;
      const prefix = from === 0 ? "" : "##";
      let to = word.length;
      let id = this.#vocab.get(prefix + candidate);
      while (id === undefined && to > from + 1) {
        to -= 1;
        candidate = candidate.slice(0, -(word[to]?.text.length ?? 1));
        id = this.#vocab.get(prefix + candidate);
      }
      if (id === undefined) {
        return [{ end, id: this.#unk, start }];
      }
      pieces.push({
        end: word[to - 1]?.end ?? end,
        id,
        start: word[from]?.start ?? start,
      });
      remaining = remaining.slice(candidate.length);
      from = to;
    }
    return pieces;
  }
}
