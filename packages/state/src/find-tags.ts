import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { fold } from "./match-parts";

const SEPARATORS = /[\s_-]+/gu;

/** Typed after a "#", a name has no spaces: "#sideproject" is Side project. */
function nameKey(name: string) {
  return fold(name).replace(SEPARATORS, "");
}

/** The tags `name` can be, and whether it would be a new one. */
export function findTags(tags: TagSelect[] | undefined, name: string) {
  const key = nameKey(name);
  const at = (tag: TagSelect) => nameKey(tag.name).indexOf(key);
  // "work" is Work before it is Homework.
  const found = (tags ?? [])
    .filter((tag) => at(tag) >= 0)
    .sort((a, b) => at(a) - at(b));
  return {
    found,
    // Without the list, the name might exist.
    isNew:
      tags !== undefined &&
      key !== "" &&
      !found.some((tag) => nameKey(tag.name) === key),
  };
}

const TYPED_TAG = /(?<=^|\s)#[\p{L}\p{M}\p{N}&/_-]*$/u;

/** The "#" being typed at the end of a text. A space or a comma ends it. */
export function typedTag(text: string) {
  const match = TYPED_TAG.exec(text);
  return (
    match && { before: text.slice(0, match.index), name: match[0].slice(1) }
  );
}
