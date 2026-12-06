/** A piece of a text: one a search matched, or the text between two. */
export interface TextPart {
  isMatch: boolean;
  text: string;
}

/** The marks NFD splits off a letter: the accent of "é", the cedilla of "ç". */
const COMBINING_MARKS = /[̀-ͯ]/gu;

/** Lower case and without accents, so "Café" and "cafe" are the same text. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/**
 * `text` cut where `search` is found in it, whatever the case or accents,
 * for showing what a search matched. The parts join back into `text`, and
 * there is one part, not a match, when the search is blank or not found.
 */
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
    const each = fold(character);
    folded += each;
    from.push(...new Array<number>(each.length).fill(index));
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
