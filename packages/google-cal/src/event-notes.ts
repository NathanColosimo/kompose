/** Not "<sam@example.com>" or "<https://…>", which plain notes have. */
const HTML_TAG_PATTERN = /<\/?[a-z][a-z\d]*(?:\s[^>]*)?\/?>/giu;
const HTML_ENTITY_PATTERN = /&(?:#39|amp|gt|lt|nbsp|quot);/gu;
const HTML_ENTITIES: Record<string, string> = {
  "&#39;": "'",
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&nbsp;": " ",
  "&quot;": '"',
};

/** Google keeps notes that have a link or a list as HTML. */
export const plainNotes = ({ description }: { description?: string }) =>
  description
    ?.replace(HTML_TAG_PATTERN, " ")
    .replace(HTML_ENTITY_PATTERN, (entity) => HTML_ENTITIES[entity] ?? entity);
