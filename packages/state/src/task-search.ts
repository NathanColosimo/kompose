import type { Task } from "@kompose/api/routers/task/contract";
import { readChecklist } from "./checklist";
import { fold, lineWith } from "./match-parts";

type SearchableTask = Pick<Task, "description" | "status" | "title"> & {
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
      ...task.tags.map((tag) => tag.name),
    ];
    if (texts.some((each) => fold(each).includes(wanted))) {
      found[task.status === "done" ? "done" : "todo"].push(task);
    }
  }
  return found;
}

/** Search the checklist items and notes without the checkbox markup. */
export function matchedNotes(
  description: string | null,
  text: string
): string | null {
  const { items, notes } = readChecklist(description ?? "");
  return lineWith([...items.map((item) => item.text), notes].join(" "), text);
}
