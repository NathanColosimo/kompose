import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";

type SearchableTask = Pick<
  TaskSelectDecoded,
  "description" | "status" | "title"
> & { tags: readonly { name: string }[] };

/** The marks NFD splits off a letter: the accent of "é", the cedilla of "ç". */
const COMBINING_MARKS = /[\u0300-\u036f]/gu;

/** Lower case and without accents, so "Café" and "cafe" are the same text. */
function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/**
 * The tasks whose title, notes or a tag's name contain `text`, whatever
 * the case or accents: those still to do apart from those done, each in the
 * order given. Blank text finds nothing.
 */
export function searchTasks<Task extends SearchableTask>(
  tasks: readonly Task[],
  text: string
): { done: Task[]; todo: Task[] } {
  const wanted = fold(text.trim());
  const found: { done: Task[]; todo: Task[] } = { done: [], todo: [] };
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
