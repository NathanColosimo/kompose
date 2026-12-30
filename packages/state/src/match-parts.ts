export interface TextPart {
  isMatch: boolean;
  text: string;
}

const COMBINING_MARKS = /[̀-ͯ]/gu;

/** Lower case and without accents, so "Café" and "cafe" are the same text. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** The parts join back into `text`. */
export function matchParts(text: string, search: string): TextPart[] {
  const wanted = fold(search.trim());
  if (!wanted) {
    return [{ isMatch: false, text }];
  }
  // Folding can drop a character (an accent written on its own) or add one,
  // so each folded character remembers where in `text` it came from.
  let folded = "";
  const from: number[] = [];
  let index = 0;
  for (const character of text) {
    // Folding ASCII only changes its case, so skip `normalize`, which is slow.
    folded += character < "\x80" ? character.toLowerCase() : fold(character);
    while (from.length < folded.length) {
      from.push(index);
    }
    index += character.length;
  }
  from.push(text.length);

  const parts: TextPart[] = [];
  let end = 0;
  let at = folded.indexOf(wanted);
  while (at !== -1) {
    const start = from[at] ?? text.length;
    const next = from[at + wanted.length] ?? text.length;
    if (start > end) {
      parts.push({ isMatch: false, text: text.slice(end, start) });
    }
    parts.push({ isMatch: true, text: text.slice(start, next) });
    end = next;
    at = folded.indexOf(wanted, at + wanted.length);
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
