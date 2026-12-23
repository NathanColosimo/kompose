import { fold, searchWords } from "@kompose/api/lib/text-search";

export interface TextPart {
  isMatch: boolean;
  text: string;
}

/** Not a letter without capitals: Chinese, for one, has no spaces between words. */
const INSIDE_WORD = /[\p{Lu}\p{Ll}\p{N}]/u;

/** One or two letters count only where a word starts: "e" is in most words. */
function indexOfWord(text: string, word: string, start: number): number {
  let at = text.indexOf(word, start);
  while (word.length < 3 && at > 0 && INSIDE_WORD.test(text.charAt(at - 1))) {
    at = text.indexOf(word, at + 1);
  }
  return at;
}

/**
 * Marks `search` where the text has it as typed, else each of its words.
 * The parts join back into `text`.
 */
export function matchParts(text: string, search: string): TextPart[] {
  const typed = fold(search.trim());
  if (!typed) {
    return [{ isMatch: false, text }];
  }
  // Folding can drop a character (an accent written on its own) or add one,
  // so each folded character remembers where in `text` it came from.
  let folded = "";
  const from: number[] = [];
  let index = 0;
  for (const character of text) {
    const each = fold(character);
    folded += each;
    from.push(...new Array<number>(each.length).fill(index));
    index += character.length;
  }
  from.push(text.length);

  const isAsTyped = folded.includes(typed);
  const wanted = isAsTyped ? [typed] : searchWords(search);
  const nextMatch = (start: number) =>
    wanted
      .map((word) => ({
        at: isAsTyped
          ? folded.indexOf(word, start)
          : indexOfWord(folded, word, start),
        word,
      }))
      .filter(({ at }) => at !== -1)
      .sort((a, b) => a.at - b.at || b.word.length - a.word.length)[0];

  const parts: TextPart[] = [];
  let end = 0;
  let match = nextMatch(0);
  while (match) {
    const start = from[match.at] ?? text.length;
    const next = from[match.at + match.word.length] ?? text.length;
    if (start > end) {
      parts.push({ isMatch: false, text: text.slice(end, start) });
    }
    parts.push({ isMatch: true, text: text.slice(start, next) });
    end = next;
    match = nextMatch(match.at + match.word.length);
  }
  if (end < text.length || parts.length === 0) {
    parts.push({ isMatch: false, text: text.slice(end) });
  }
  return parts;
}

const SPACES = /\s+/gu;
const CUT_WORD = /^\S*\s/u;
const LEAD_CHARACTERS = 24;

/** Keep the first match visible when a search row truncates the end of the line. */
export function lineWith(
  text: string | undefined,
  query: string
): string | null {
  const line = (text ?? "").replace(SPACES, " ").trim();
  const [first, second] = matchParts(line, query);
  if (first?.isMatch) {
    return line;
  }
  if (!(first && second)) {
    return null;
  }
  const before = first.text;
  if (before.length <= LEAD_CHARACTERS) {
    return line;
  }
  const lead = before.slice(-LEAD_CHARACTERS).replace(CUT_WORD, "");
  return `…${lead}${line.slice(before.length)}`;
}
