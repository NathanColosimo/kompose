/** What a search reads of one task or event: its title, then the rest. */
type Texts = readonly (string | null | undefined)[];

const COMBINING_MARKS = /[\u0300-\u036F]/gu;
const SPACES = /\s+/u;
const BETWEEN_WORDS = /[^\p{L}\p{N}]+/gu;

/** Lower case and without accents, so "Café" and "cafe" are the same text. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

export function searchWords(search: string): string[] {
  return fold(search).split(SPACES).filter(Boolean);
}

/** The words of `search` that none of `texts` has, even inside another word. */
export function missingWords(texts: Texts, search: string): string {
  const all = fold(texts.join(" "));
  return searchWords(search)
    .filter((word) => !all.includes(word))
    .join(" ");
}

/** With a space before each word, and nothing else between them. */
function spaced(text: string): string {
  return ` ${fold(text).replace(BETWEEN_WORDS, " ").trim()}`;
}

function rank([title, ...rest]: Texts, search: string): number {
  const inTitle = !missingWords([title], search);
  const text = spaced((inTitle ? [title] : [title, ...rest]).join(" "));
  const matches = [
    text.includes(spaced(search)),
    searchWords(search).every((word) => text.includes(spaced(word))),
    true,
  ];
  return (inTitle ? 0 : matches.length) + matches.indexOf(true);
}

/**
 * The items with every word of `search`, in any order, the best match first.
 * All in the title is better than some in the other texts. After that, the
 * search as typed comes before its words apart, and those before a word that
 * is only inside another.
 */
export function bestFirst<T>(
  items: readonly T[],
  search: string,
  textsOf: (item: T) => Texts
): T[] {
  return items
    .map((item) => ({ item, texts: textsOf(item) }))
    .filter(({ texts }) => !missingWords(texts, search))
    .map(({ item, texts }) => ({ item, rank: rank(texts, search) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}
