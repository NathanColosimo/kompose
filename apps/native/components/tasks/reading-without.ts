import { resolveFields, splitRepeatTime } from "@kompose/task-parser/fields";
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
  // takes off the repeat. Taking off only the repeat keeps a typed time,
  // even one the model read as part of the repeat ("every weekday 9am").
  start: ["S", "R"],
} satisfies Record<string, Label[]>;

/** A part of a reading that can be taken off: one of these, or a tag's ID. */
export type ReadField = keyof typeof FIELD_LABELS;

/**
 * `read` with the parts in `without` (`ReadField`s and tag IDs) not read:
 * their words are title again, as they were typed, with the words before
 * them that no part was read from ("for" in "lunch 1pm for 1h"). "Read
 * Tomorrow and Tomorrow" without `start` has no date and keeps its whole
 * title. `text` is what was read, when `read` is of it.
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
  const keepsTime = without.has("repeat") && !without.has("start");
  const sorted = [...read.spans]
    .sort((a, b) => a.start - b.start)
    .flatMap((span) =>
      keepsTime && span.label === "R" ? splitRepeatTime(span) : [span]
    );
  const spans = sorted.map((span, index) => {
    if (
      !(
        labels.has(span.label) ||
        (span.label === "G" && offTags.has(tagKey(span.text)))
      )
    ) {
      return span;
    }
    if (text === undefined) {
      return { ...span, label: "T" as const };
    }
    // From the end of the span before: a cue word between the two was
    // left out of both, and goes back with the words it led.
    const start = sorted[index - 1]?.end ?? 0;
    return {
      end: span.end,
      label: "T" as const,
      start,
      text: text.slice(start, span.end),
    };
  });
  // A part taken off takes off only its own: the start and the repeat
  // stay as read. Read again, "9am" left by a repeat taken off would be
  // the next 9 AM, maybe on another day than the repeat's first.
  const fields = resolveFields({ now, spans, text });
  const start = without.has("start") ? fields : read;
  return {
    ...fields,
    recurrence: without.has("repeat") ? null : start.recurrence,
    spans,
    startDate: start.startDate,
    startTime: start.startTime,
    tags,
  };
}
