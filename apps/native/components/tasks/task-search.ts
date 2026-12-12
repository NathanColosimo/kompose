import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { readChecklist } from "@kompose/state/checklist";
import { fold, matchParts } from "@kompose/state/match-parts";

type SearchableTask = Pick<
  TaskSelectDecoded,
  "description" | "status" | "title"
> & { tags: readonly { name: string }[] };

/** How much of the notes a result's row shows before what matched. */
const NOTES_LEAD = 24;
const WHITE_SPACE = /\s+/gu;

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

/**
 * The notes and checklist items as one line, from a few words before the
 * match so that it is on screen. Null when they hold no match.
 */
export function matchedNotes(
  description: string | null,
  text: string
): string | null {
  const { items, notes } = readChecklist(description ?? "");
  const line = [...items.map((item) => item.text), notes]
    .join(" ")
    .replace(WHITE_SPACE, " ")
    .trim();
  const parts = matchParts(line, text);
  if (!parts.some((part) => part.isMatch)) {
    return null;
  }
  const before = parts[0]?.isMatch ? "" : (parts[0]?.text ?? "");
  if (before.length <= NOTES_LEAD) {
    return line;
  }
  const lead = before.slice(-NOTES_LEAD);
  return `…${lead.slice(lead.indexOf(" ") + 1)}${line.slice(before.length)}`;
}
