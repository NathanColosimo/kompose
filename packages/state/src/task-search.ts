import { fold, missingWords, taskTexts } from "@kompose/api/lib/text-search";
import type { Task } from "@kompose/api/routers/task/contract";
import { lineWith } from "./match-parts";

type SearchableTask = Pick<
  Task,
  "checklist" | "description" | "status" | "title"
> & {
  tags: readonly { name: string }[];
};

/**
 * The tasks with every word of `text`: first those with it in the title as
 * typed, then those with all its words there.
 */
export function searchTasks<T extends SearchableTask>(
  tasks: readonly T[],
  text: string
): { done: T[]; todo: T[] } {
  const typed = fold(text.trim());
  const asTyped: T[] = [];
  const inTitle: T[] = [];
  const elsewhere: T[] = [];
  for (const task of typed ? tasks : []) {
    if (fold(task.title).includes(typed)) {
      asTyped.push(task);
    } else if (!missingWords([task.title], text)) {
      inTitle.push(task);
    } else if (!missingWords(taskTexts(task), text)) {
      elsewhere.push(task);
    }
  }
  const found = [...asTyped, ...inTitle, ...elsewhere];
  return {
    done: found.filter((task) => task.status === "done"),
    todo: found.filter((task) => task.status !== "done"),
  };
}

/** The checklist and notes as one line, from just before what the title lacks. */
export function matchedNotes(
  task: Pick<Task, "checklist" | "description" | "title">,
  text: string
): string | null {
  return lineWith(
    [...task.checklist.map((item) => item.text), task.description].join(" "),
    missingWords([task.title], text)
  );
}
