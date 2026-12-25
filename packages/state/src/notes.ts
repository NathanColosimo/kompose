/** Words of notes, or a link in them. */
export interface NotePart {
  href?: string;
  text: string;
}

/** Without the punctuation after it, but with the "(b)" of "…/a_(b)". */
const ADDRESS =
  /\b(?:https?:\/\/|mailto:|tel:)(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"().,;:!?'\]])/giu;

/** Plain notes, their addresses as links. */
export function readNotes(notes: string): NotePart[] {
  const parts: NotePart[] = [];
  let at = 0;
  for (const { 0: address, index } of notes.matchAll(ADDRESS)) {
    parts.push({ text: notes.slice(at, index) });
    parts.push({ href: address, text: address });
    at = index + address.length;
  }
  parts.push({ text: notes.slice(at) });
  return parts.filter(({ text }) => text);
}

const NUMBERED_LIST = /<ol[\s>].*?<\/ol>/gisu;
const ITEM = /<li(?:\s[^>]*)?>/giu;
const LINE_ENDS =
  /(?:<(?:\/li|\/?(?:blockquote|div|h[1-6]|ol|p|table|tr|ul)(?:\s[^>]*)?)>\s*)+/giu;
const LINE_BREAK = /<br\s*\/?>\n?/giu;
const EMPTY_LINES = /\n{3,}/gu;
/** Its parts can't run on into the next tag, or hostile notes take a second. */
const LINK =
  /<a\s[^<>]*?href\s*=\s*(?<quote>["'])(?<address>(?:(?!\k<quote>)[^<>])*)\k<quote>[^<>]*>(?<words>.*?)<\/a>/gisu;
/** Not "<sam@example.com>" or "<https://…>", which plain notes have. */
const TAG = /<\/?[a-z][a-z\d]*(?:\s[^>]*)?\/?>/giu;
const ENTITY =
  /&(?:#(?<decimal>\d{1,6})|#x(?<hex>[\da-f]{1,5})|(?<name>[a-z]+));/giu;
const ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};
const LINKABLE = /^(?:https?:\/\/|mailto:|tel:)/iu;

const plain = (html: string) =>
  html
    .replace(TAG, "")
    .replace(ENTITY, (entity, decimal?: string, hex?: string, name?: string) =>
      name
        ? (ENTITIES[name.toLowerCase()] ?? entity)
        : String.fromCodePoint(Number(decimal ?? `0x${hex}`))
    );

/**
 * An event's notes. Google keeps those with a link, a list or bold words as
 * HTML: its lines, lists and links are read, and the rest is left out.
 */
export function readEventNotes(html: string): NotePart[] {
  if (html.search(TAG) < 0) {
    return readNotes(plain(html));
  }
  const lines = html
    .replace(NUMBERED_LIST, (list) => {
      let number = 0;
      return list.replace(ITEM, () => {
        number += 1;
        return `${number}. `;
      });
    })
    .replace(ITEM, "• ")
    .replace(LINE_ENDS, "\n")
    .replace(LINE_BREAK, "\n")
    .replace(EMPTY_LINES, "\n\n")
    .trim();
  const parts: NotePart[] = [];
  let at = 0;
  for (const link of lines.matchAll(LINK)) {
    parts.push(...readNotes(plain(lines.slice(at, link.index))));
    const href = plain(link.groups?.address ?? "").trim();
    const text = plain(link.groups?.words ?? "") || href;
    parts.push(LINKABLE.test(href) ? { href, text } : { text });
    at = link.index + link[0].length;
  }
  return [...parts, ...readNotes(plain(lines.slice(at)))];
}

/** Notes as they're edited: a link's words are followed by its address. */
export const notesText = (parts: NotePart[]) =>
  parts
    .map(({ href, text }) =>
      href && text !== href && text !== href.replace(LINKABLE, "")
        ? `${text} (${href})`
        : text
    )
    .join("");
