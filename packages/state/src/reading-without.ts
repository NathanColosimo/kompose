import { isAllDayWords } from "@kompose/state/event-title-spans";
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
  // takes off the repeat.
  start: ["S", "R"],
} satisfies Record<string, Label[]>;

export type ReadField = keyof typeof FIELD_LABELS;

/**
 * `without` holds `ReadField`s and tag IDs, whose words are title again.
 * With `day`, a time or repeat that names no day of its own ("at 9am") lands
 * on it instead of today.
 */
export function readingWithout(
  given: ParsedTask,
  without: ReadonlySet<string>,
  now: Temporal.ZonedDateTime,
  day?: Temporal.PlainDate
): ParsedTask {
  // Added today, "daily at 8am" still starts tomorrow once it's 9.
  const defaultDay = day?.equals(now.toPlainDate()) ? undefined : day;
  const { text } = given;
  const read = defaultDay
    ? {
        ...given,
        ...resolveFields({ defaultDay, now, spans: given.spans, text }),
      }
    : given;
  if (without.size === 0) {
    return read;
  }
  const labels = new Set<Label>(
    Object.entries(FIELD_LABELS).flatMap(([field, each]) =>
      without.has(field) ? each : []
    )
  );
  // "Team lunch until 2": no deadline, so its words say when it is.
  if (without.has("start") && read.startDate && !read.dueDate) {
    labels.add("U");
  }
  const tags: ParsedTask["tags"] = [];
  const offTags = new Set<string>();
  for (const tag of read.tags) {
    if (without.has(tag.id)) {
      offTags.add(tagKey(tag.name));
    } else {
      tags.push(tag);
    }
  }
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
        (span.label === "G" && offTags.has(tagKey(span.text))) ||
        // An event's "all day" is filler, but part of when it is.
        (labels.has("S") && span.label === "F" && isAllDayWords(span.text))
      )
    ) {
      return span;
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
  // A part taken off takes off only its own. Read again, "9am" left by a repeat
  // would be the next 9 AM, maybe on another day than the repeat's first.
  const fields = resolveFields({ defaultDay, now, spans, text });
  const start = without.has("start") ? fields : read;
  return {
    ...fields,
    allDay: start.allDay,
    recurrence: without.has("repeat") ? null : start.recurrence,
    spans,
    startDate: start.startDate,
    startTime: start.startTime,
    tags,
    text,
  };
}
