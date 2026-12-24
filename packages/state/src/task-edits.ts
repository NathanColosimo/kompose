import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskUpdateVariables } from "./subtasks";
import type { TaskFormValues } from "./task-reading";
import { resolvedTitle } from "./task-reading";
import { taskRecurrenceEquals } from "./task-recurrence";

/**
 * Compared by value, because a change can rebuild what it leaves the same:
 * moving an event's day makes new objects for its unchanged times.
 */
export function changedFields<Draft extends object>(
  shown: Draft,
  next: Draft
): Partial<Draft> {
  // Object.entries and fromEntries widen the draft's keys to string.
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(shown[key as keyof Draft])
    )
  ) as Partial<Draft>;
}

/** What an editor's values write, with its title as `read`. */
export function writtenFields(values: TaskFormValues, read: ParsedTask | null) {
  return {
    // Trimmed: notes typed like a checklist item lose the blank line that
    // kept them notes, and become checklist items.
    description: values.description.trim() || null,
    dueDate: values.dueDate,
    durationMinutes: values.durationMinutes,
    links: values.links,
    recurrence: values.recurrence,
    startDate: values.startDate,
    startTime: values.startTime,
    tagIds: values.tagIds,
    title: resolvedTitle(values, read),
  };
}

/**
 * What an editor saves of a task: only the fields edited in it. The others
 * can have changed on another device, or be different on each day of a series.
 */
export function editedFields(
  saved: TaskFormValues,
  values: TaskFormValues
): Pick<TaskUpdateVariables, "failureMessage" | "task"> {
  const written = writtenFields(values, null);
  const { recurrence, ...task } = changedFields(
    writtenFields(saved, null),
    written
  );
  return {
    failureMessage: `Couldn't save “${written.title}”`,
    task:
      // Apply in the Repeat form builds even the same repeat anew.
      recurrence === undefined ||
      taskRecurrenceEquals(saved.recurrence, recurrence)
        ? task
        : // The server gives a new repeat's days only the tags sent with it.
          { ...task, recurrence, tagIds: written.tagIds },
  };
}
