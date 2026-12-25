/** Words of notes, or a link in them. */
export interface NotePart {
  href?: string;
  text: string;
}

/**
 * Without the punctuation after it, but with the "(b)" of "…/a_(b)". A mail
 * address counts only as a whole word: half of one is somebody else's.
 */
const ADDRESS =
  /\b(?:https?:\/\/|mailto:|tel:)(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"().,;:!?'\]])|(?<=^|[\s<("[,;:])\w[\w.%+'-]*@(?:[\w-]+\.)+[a-z]{2,}(?![\p{L}\p{N}_@-]|\.[\p{L}\p{N}])/giu;

/** Plain notes, their addresses as links. */
export function readNotes(notes: string): NotePart[] {
  const parts: NotePart[] = [];
  let at = 0;
  for (const { 0: address, index } of notes.matchAll(ADDRESS)) {
    parts.push({ text: notes.slice(at, index) });
    parts.push({
      href: LINKABLE.test(address) ? address : `mailto:${address}`,
      text: address,
    });
    at = index + address.length;
  }
  parts.push({ text: notes.slice(at) });
  return parts.filter(({ text }) => text);
}

// No part of a tag runs on into the next one, or hostile notes take a second.
const LIST_OR_ITEM =
  /<(?:(?<end>\/)?(?<list>[ou]l)(?:\s[^<>]*)?>|li(?:\s[^<>]*)?>\s*(?:<(?:div|p)(?:\s[^<>]*)?>\s*)*)/giu;
const LINE_ENDS =
  /(?:<(?:\/li|\/?(?:blockquote|div|h[1-6]|ol|p|table|tr|ul)(?:\s[^<>]*)?)>\s*)+/giu;
const LINE_BREAK = /<br\s*\/?>\n?/giu;
const EMPTY_LINES = /\n{3,}/gu;
const LINK =
  /<a\s[^<>]*?href\s*=\s*(?<quote>["'])(?<address>(?:(?!\k<quote>)[^<>])*)\k<quote>[^<>]*>(?<words>.*?)<\/a>/gisu;
/** Real tags only: plain notes have "<TBD>" and "<sam@example.com>" too. */
const TAG_NAMES =
  "a|b|blockquote|br|div|em|font|h[1-6]|hr|html-blob|i|img|li|ol|p|s|script|span|strong|style|table|tbody|td|tfoot|th|thead|tr|u|ul";
const TAG = new RegExp(`</?(?:${TAG_NAMES})(?:\\s[^<>]*)?/?>`, "giu");
const TAG_START = new RegExp(`<(?=/?(?:${TAG_NAMES})[\\s/>])`, "giu");
const ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  rsquo: "’",
};
const ENTITY = new RegExp(
  `&(?:#(?<decimal>\\d{1,6})|#x(?<hex>[\\da-f]{1,5})|(?<name>${Object.keys(ENTITIES).join("|")}));`,
  "giu"
);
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
  // The last number in each list that's open, NaN for bullets.
  const numbers: number[] = [];
  const lines = html
    .replace(LIST_OR_ITEM, (tag, end?: string, list?: string) => {
      if (end) {
        numbers.pop();
      } else if (list) {
        numbers.push(list.toLowerCase() === "ol" ? 0 : Number.NaN);
      } else {
        const number = (numbers.pop() ?? Number.NaN) + 1;
        numbers.push(number);
        return number ? `${number}. ` : "• ";
      }
      return tag;
    })
    .replace(LINE_ENDS, "\n")
    .replace(LINE_BREAK, "\n")
    .replace(EMPTY_LINES, "\n\n")
    .trim();
  const parts: NotePart[] = [];
  let at = 0;
  for (const link of lines.matchAll(LINK)) {
    parts.push(...readNotes(plain(lines.slice(at, link.index))));
    // By number: on the phone (Hermes), `matchAll` gives no `groups`.
    const href = plain(link[2] ?? "").trim();
    const text = plain(link[3] ?? "") || href;
    parts.push(LINKABLE.test(href) ? { href, text } : { text });
    at = link.index + link[0].length;
  }
  return [...parts, ...readNotes(plain(lines.slice(at)))];
}

/** Typed notes for Google: only what reads as HTML there and here is escaped. */
export const writeEventNotes = (text: string) =>
  text
    .replace(ENTITY, (entity) => `&amp;${entity.slice(1)}`)
    .replace(TAG_START, "&lt;");

/** Notes as they're edited: a link's words are followed by its address. */
export const notesText = (parts: NotePart[]) =>
  parts
    .map(({ href, text }) => {
      if (!href || text === href || `mailto:${text}` === href) {
        return text;
      }
      return href.endsWith(`://${text}`) ? href : `${text} (${href})`;
    })
    .join("");
