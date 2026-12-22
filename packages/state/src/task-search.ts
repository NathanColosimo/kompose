import { bestFirst, missingWords } from "@kompose/api/lib/text-search";
import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { readChecklist } from "./checklist";
import { lineWith } from "./match-parts";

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
  const found = text.trim()
    ? bestFirst(tasks, text, (task) => [
        task.title,
        task.description,
        ...task.tags.map((tag) => tag.name),
      ])
    : [];
  return {
    done: found.filter((task) => task.status === "done"),
    todo: found.filter((task) => task.status !== "done"),
  };
}

/** The line of the notes with what the title lacks, without checkbox markup. */
export function matchedNotes(
  { description, title }: Pick<Task, "description" | "title">,
  search: string
): string | null {
  const missing = missingWords([title], search);
  if (!(description && missing)) {
    return null;
  }
  const { items, notes } = readChecklist(description);
  return lineWith(
    [...items.map((item) => item.text), notes].join(" "),
    missing
  );
}
