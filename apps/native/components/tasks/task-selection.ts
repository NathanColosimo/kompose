import { taskById } from "@kompose/api/routers/task/occurrences";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { atom } from "jotai";

/**
 * Null when not selecting. An atom, not the screen's state: the tab layout
 * reads it too, to hide the tab bar.
 */
export const selectedTaskIdsAtom = atom<ReadonlySet<string> | null>(null);

export const isSelectingTasksAtom = atom(
  (get) => get(selectedTaskIdsAtom) !== null
);

export const selectedTasksAtom = atom((get) => {
  const selected = get(selectedTaskIdsAtom);
  if (!selected?.size) {
    return [];
  }
  const snapshot = get(tasksQueryAtom).data;
  return snapshot
    ? [...selected].flatMap((id) => taskById(snapshot, id) ?? [])
    : [];
});
