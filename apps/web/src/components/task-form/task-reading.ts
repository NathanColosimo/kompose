import { readingWithout } from "@kompose/state/reading-without";
import type { TaskFormValues } from "@kompose/state/task-reading";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { Temporal } from "temporal-polyfill";

// Clearing a suggestion puts the words back in the title. Replacing its
// value keeps the new value without putting the old one in the title.
// `day` is where a time with no day of its own lands (`readingWithout`).
export function taskReadingAfterEdits(
  parsed: ParsedTask,
  edits: Partial<TaskFormValues>,
  day?: Temporal.PlainDate | null
) {
  const without = new Set<string>();
  if (edits.startDate === null) {
    without.add("start");
  }
  if (edits.dueDate === null) {
    without.add("due");
  }
  if (edits.recurrence === null) {
    without.add("repeat");
  }
  if (edits.description === "") {
    without.add("note");
  }
  if (edits.links?.length === 0) {
    without.add("link");
  }
  for (const tag of parsed.tags) {
    if (edits.tagIds && !edits.tagIds.includes(tag.id)) {
      without.add(tag.id);
    }
  }
  return readingWithout(parsed, without, Temporal.Now.zonedDateTimeISO(), day);
}
