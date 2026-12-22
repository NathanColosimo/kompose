import type { Event } from "./schema";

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

/** What a search reads of an event, its title first. */
export const searchedTexts = (
  event: Pick<Event, "description" | "location" | "summary">
) => [event.summary, event.location, plainNotes(event)];
