/** WordPiece with BERT normalization and UTF-16 offsets into the original text. */
interface Piece {
  end: number;
  id: number;
  start: number;
}

const MAX_WORD_CHARS = 100;
const ASCII = /^[\t\n\r -~]*$/u;
const DROPPED = /[\uFFFD\p{Cc}\p{Cf}]/u;
const MARKS = /\p{Mn}/gu;
const CJK =
  /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B820}-\u{2CEAF}\u{2F800}-\u{2FA1F}]/u;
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
    this.#vocab = new Map(vocab.map((token, id) => [token, id]));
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
        piece.start = mapped.starts[piece.start] as number;
        piece.end = mapped.ends[piece.end - 1] as number;
      }
    }
    return pieces;
  }

  #word(word: string, start: number, pieces: Piece[]) {
    const first = pieces.length;
    const end = start + word.length;
    // oxlint-disable-next-line typescript/no-misused-spread -- counted as the model's own tokenizer does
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
        pieces.push({ end: start + to, id, start: start + from });
        from = to;
      }
      if (from === word.length) {
        return;
      }
    }
    pieces.length = first;
    pieces.push({ end, id: this.#unk, start });
  }
}
