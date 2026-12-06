import { resolveFields } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { tagKey } from "@kompose/task-parser/parser";
import type { Label } from "@kompose/task-parser/spans";
import type { Temporal } from "temporal-polyfill";

/** The span labels behind each part of a reading that can be taken off. */
const FIELD_LABELS = {
  due: ["U"],
  duration: ["M"],
  link: ["L"],
  note: ["D"],
  repeat: ["R"],
  // A repeat also sets the start ("every monday"), so taking off the start
  // takes off the repeat. Taking off only the repeat keeps a typed time.
  start: ["S", "R"],
} satisfies Record<string, Label[]>;

/** A part of a reading that can be taken off: one of these, or a tag's ID. */
export type ReadField = keyof typeof FIELD_LABELS;

/**
 * `read` with the parts in `without` (`ReadField`s and tag IDs) not read:
 * their words are title again. "Read Tomorrow and Tomorrow" without `start`
 * has no date and keeps its whole title. `text` is what was read, when
 * `read` is of it.
 */
export function readingWithout(
  read: ParsedTask,
  without: ReadonlySet<string>,
  now: Temporal.ZonedDateTime,
  text?: string
): ParsedTask {
  if (without.size === 0) {
    return read;
  }
  const labels = new Set<Label>(
    Object.entries(FIELD_LABELS).flatMap(([field, each]) =>
      without.has(field) ? each : []
    )
  );
  const tags = read.tags.filter((tag) => !without.has(tag.id));
  const offTags = new Set(
    read.tags
      .filter((tag) => without.has(tag.id))
      .map((tag) => tagKey(tag.name))
  );
  const spans = read.spans.map((span) =>
    labels.has(span.label) ||
    (span.label === "G" && offTags.has(tagKey(span.text)))
      ? { ...span, label: "T" as const }
      : span
  );
  return { ...resolveFields({ now, spans, text }), spans, tags };
}
