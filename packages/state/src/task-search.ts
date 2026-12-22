import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { readChecklist } from "./checklist";
import { fold, lineWith } from "./match-parts";

/** The tasks with a repeating one once, at its next open time. */
export function oncePerSeries<
  T extends Pick<Task, "seriesMasterId" | "startDate" | "status">,
>(tasks: readonly T[], today: Temporal.PlainDate): T[] {
  const next = new Map<string, T>();
  for (const task of tasks) {
    const { seriesMasterId, startDate, status } = task;
    if (
      seriesMasterId &&
      startDate &&
      status !== "done" &&
      Temporal.PlainDate.compare(startDate, today) >= 0
    ) {
      const soonest = next.get(seriesMasterId)?.startDate;
      if (!soonest || Temporal.PlainDate.compare(startDate, soonest) < 0) {
        next.set(seriesMasterId, task);
      }
    }
  }
  return tasks.filter(
    (task) =>
      task.seriesMasterId === null || next.get(task.seriesMasterId) === task
  );
}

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
