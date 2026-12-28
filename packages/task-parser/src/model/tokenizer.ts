/** WordPiece with BERT normalization and UTF-16 offsets into the original text. */
interface Piece {
  end: number;
  id: number;
  start: number;
  /** UTF-16 start before normalization, shared by all pieces of a word. */
  wordStart: number;
}

const MAX_WORD_CHARS = 100;
const ASCII = /^[\t\n\r -~]*$/u;
const DROPPED = /[\uFFFD\p{Cc}\p{Cf}]/u;
const MARKS = /\p{Mn}/gu;
const CJK =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2f800}-\u{2fa1f}]/u;
// The pre-tokenizer isolates ASCII symbols, Unicode punctuation and CJK.
const isolated =
  /[!-/:-@[-`{-~\p{P}]/u.source.slice(1, -1) + CJK.source.slice(1, -1);
const WORD = new RegExp(`[${isolated}]|[^\\s${isolated}]+`, "gu");

function normalize(source: string) {
  let text = "";
  let offset = 0;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const char of source) {
    const start = offset;
    offset += char.length;
    if (DROPPED.test(char) && char !== "\t" && char !== "\n" && char !== "\r") {
      continue;
    }
    const part = CJK.test(char)
      ? char
      : char.toLowerCase().normalize("NFD").replace(MARKS, "");
    text += part;
    while (starts.length < text.length) {
      starts.push(start);
      ends.push(offset);
    }
  }
  return { ends, starts, text };
}

export class WordPiece {
  readonly #vocab: Map<string, number>;
  readonly #unk: number;

  constructor(vocab: string[]) {
    this.#vocab = new Map();
    vocab.forEach((token, id) => {
      this.#vocab.set(token, id);
    });
    this.#unk = this.#vocab.get("[UNK]") ?? 1;
  }

  encode(text: string): Piece[] {
    const mapped = ASCII.test(text) ? undefined : normalize(text);
    const normalized = mapped?.text ?? text.toLowerCase();
    const pieces: Piece[] = [];
    for (const { 0: word, index } of normalized.matchAll(WORD)) {
      this.#word(word, index, pieces);
    }
    if (mapped) {
      for (const piece of pieces) {
        // Every normalized code unit has an original start and end.
        piece.start = mapped.starts[piece.start] as number;
        piece.wordStart = mapped.starts[piece.wordStart] as number;
        piece.end = mapped.ends[piece.end - 1] as number;
      }
    }
    return pieces;
  }

  #word(word: string, start: number, pieces: Piece[]) {
    const first = pieces.length;
    const end = start + word.length;
    if (word.length <= MAX_WORD_CHARS || [...word].length <= MAX_WORD_CHARS) {
      let from = 0;
      while (from < word.length) {
        const prefix = from === 0 ? "" : "##";
        let to = word.length;
        let id = this.#vocab.get(prefix + word.slice(from, to));
        while (id === undefined && to > from + 1) {
          to -= 1;
          id = this.#vocab.get(prefix + word.slice(from, to));
        }
        if (id === undefined) {
          break;
        }
        pieces.push({
          end: start + to,
          id,
          start: start + from,
          wordStart: start,
        });
        from = to;
      }
      if (from === word.length) {
        return;
      }
    }
    pieces.length = first;
    pieces.push({ end, id: this.#unk, start, wordStart: start });
  }
}
