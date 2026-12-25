import type { LinkMeta, Task } from "@kompose/api/routers/task/contract";
import { moveSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { readingWithout } from "@kompose/state/reading-without";
import { outsideParent } from "@kompose/state/subtasks";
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

// Clearing a suggestion puts the words back in the title. Replacing its
// value keeps the new value without putting the old one in the title.
// `day` is where a time with no day of its own lands (`readingWithout`).
export function taskReadingAfterEdits(
  parsed: ParsedTask,
  edits: Partial<TaskFormValues>,
  day?: Temporal.PlainDate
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

/**
 * A subtask from one typed line, read as a new task's title is. If its parent
 * has a start day, it starts today, or on the nearest day inside the parent's
 * dates. What it can't have stays in its title: a repeat, and dates outside
 * the parent's, with why in `refusal`.
 */
export function readNewSubtask({
  linkMeta,
  parentDates,
  parsed,
  text,
  today,
}: {
  linkMeta: Record<string, LinkMeta>;
  /** As edited, and as saved: the server can get this before or after Save. */
  parentDates: Pick<Task, "dueDate" | "startDate" | "title">[];
  parsed: ParsedTask | null;
  text: string;
  today: Temporal.PlainDate;
}): { refusal: string | null; values: TaskFormValues } {
  const refusalOf = (dates: Pick<Task, "dueDate" | "startDate">) => {
    const [edited, saved] = parentDates.map((parent) =>
      outsideParent(dates, parent)
    );
    return edited ?? (saved ? `${saved} until you save` : null);
  };
  const nearest = parentDates.reduce<Pick<Task, "dueDate" | "startDate">>(
    (dates, parent) => moveSubtaskInsideParent(dates, parent),
    { dueDate: null, startDate: today }
  );
  const initial = {
    ...EMPTY_TASK_FORM_VALUES,
    startDate:
      parentDates[0]?.startDate && !refusalOf(nearest)
        ? nearest.startDate
        : null,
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
  const refusal = refusalOf(values);
  return {
    refusal,
    values: refusal ? readWith({ dueDate: null, startDate: null }) : values,
  };
}
