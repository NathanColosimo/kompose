import { fold } from "@kompose/api/lib/text-search";

export interface TextPart {
  isMatch: boolean;
  text: string;
}

/**
 * Marks `search` where the text has it as typed, else each of its words but
 * the shortest: "e" is in most words. The parts join back into `text`.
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
    // Folding ASCII only changes its case, so skip `normalize`, which is slow.
    folded += character < "\u0080" ? character.toLowerCase() : fold(character);
    while (from.length < folded.length) {
      from.push(index);
    }
    index += character.length;
  }
  from.push(text.length);

  const wanted = folded.includes(typed)
    ? [typed]
    : typed.split(SPACES).filter((word) => word.length > 2);
  const parts: TextPart[] = [];
  let end = 0;
  for (let at = 0; at < folded.length; at += 1) {
    const word = wanted.find((each) => folded.startsWith(each, at));
    if (!word) {
      continue;
    }
    const start = from[at] ?? text.length;
    const next = from[at + word.length] ?? text.length;
    if (start > end) {
      parts.push({ isMatch: false, text: text.slice(end, start) });
    }
    parts.push({ isMatch: true, text: text.slice(start, next) });
    end = next;
    at += word.length - 1;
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
