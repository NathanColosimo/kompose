import type { LinkMeta, Task } from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import { readingWithout } from "@kompose/state/reading-without";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { resolvedTitle, withReading } from "@kompose/state/task-reading";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { Temporal } from "temporal-polyfill";

export const EMPTY_TASK_FORM_VALUES: TaskFormValues = {
  description: "",
  dueDate: null,
  durationMinutes: 30,
  links: [],
  recurrence: null,
  startDate: null,
  startTime: null,
  tagIds: [],
  title: "",
};

// Clearing a suggestion puts its words back in the title, except a "#tag".
// Replacing its value keeps the new value without putting the old one in the
// title. `day` is where a time with no day of its own lands
// (`readingWithout`), and `takenOff` are the parts and tags whose chip was
// taken off.
export function taskReadingAfterEdits(
  parsed: ParsedTask,
  edits: Partial<TaskFormValues>,
  day?: Temporal.PlainDate,
  takenOff?: ReadonlySet<string>
) {
  const without = new Set(takenOff);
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

/**
 * A subtask from one typed line, read as a new task's title is. It starts
 * today, or on the nearest day inside its parent's dates. What it can't have
 * stays in its title: a repeat, and dates outside the parent's.
 */
export function readNewSubtask({
  linkMeta,
  parentDates,
  parsed,
  text,
  today,
}: {
  linkMeta: Record<string, LinkMeta>;
  /** As saved, and as edited: the server can get this before or after Save. */
  parentDates: Pick<Task, "dueDate" | "startDate">[];
  parsed: ParsedTask | null;
  text: string;
  today: Temporal.PlainDate;
}): TaskFormValues {
  const fits = (dates: Pick<Task, "dueDate" | "startDate">) =>
    parentDates.every((parent) => isSubtaskInsideParent(dates, parent));
  const nearest = parentDates.reduce(
    (dates, parent) => moveSubtaskInsideParent(dates, parent),
    { dueDate: null, startDate: today }
  );
  const initial = {
    ...EMPTY_TASK_FORM_VALUES,
    startDate: fits(nearest) ? nearest.startDate : null,
    title: text,
  };
  const readWith = (edits: Partial<TaskFormValues>) => {
    const read =
      parsed &&
      taskReadingAfterEdits(
        // A tag guessed for a line that names none can't be seen there. Any
        // tag words ("for errands") leave the title, so what they were read
        // as stays.
        {
          ...parsed,
          tags: parsed.spans.some(({ label }) => label === "G")
            ? parsed.tags
            : [],
        },
        { ...edits, recurrence: null },
        initial.startDate ?? undefined
      );
    const values = withReading(initial, read, linkMeta);
    return { ...values, title: resolvedTitle(values, read) || text };
  };
  const values = readWith({});
  return fits(values) ? values : readWith({ dueDate: null, startDate: null });
}
