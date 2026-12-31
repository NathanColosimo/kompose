import type { Task } from "@kompose/api/routers/task/contract";
import { atom, useAtom } from "jotai";

/**
 * Null when not selecting. An atom, not the screen's state: the tab layout
 * reads it too, to hide the tab bar.
 */
const selectedTaskIdsAtom = atom<ReadonlySet<string> | null>(null);

export const isSelectingTasksAtom = atom(
  (get) => get(selectedTaskIdsAtom) !== null
);

export function useSelectedTasks(tasks: readonly Task[] | undefined) {
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const selectedTasks = selected
    ? (tasks ?? []).filter((task) => selected.has(task.id))
    : [];
  return { selected, selectedTasks, setSelected };
}
