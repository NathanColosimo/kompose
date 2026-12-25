import type { Task } from "@kompose/api/routers/task/contract";
import { fold, lineWith } from "./match-parts";

type SearchableTask = Pick<
  Task,
  "checklist" | "description" | "status" | "title"
> & {
  tags: readonly { name: string }[];
};

export function searchTasks<T extends SearchableTask>(
  tasks: readonly T[],
  text: string
): { done: T[]; todo: T[] } {
  const wanted = fold(text.trim());
  const found: { done: T[]; todo: T[] } = { done: [], todo: [] };
  if (!wanted) {
    return found;
  }
  for (const task of tasks) {
    const texts = [
      task.title,
      task.description ?? "",
      ...task.checklist.map((item) => item.text),
      ...task.tags.map((tag) => tag.name),
    ];
    if (texts.some((each) => fold(each).includes(wanted))) {
      found[task.status === "done" ? "done" : "todo"].push(task);
    }
  }
  return found;
}

/** The checklist and notes as one line, from just before what matched. */
export function matchedNotes(
  { checklist, description }: Pick<Task, "checklist" | "description">,
  text: string
): string | null {
  return lineWith(
    [...checklist.map((item) => item.text), description].join(" "),
    text
  );
}
