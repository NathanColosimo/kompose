import { atom } from "jotai";

/**
 * Null when not selecting. An atom, not the screen's state: the tab layout
 * reads it too, to hide the tab bar.
 */
export const selectedTaskIdsAtom = atom<ReadonlySet<string> | null>(null);

export const isSelectingTasksAtom = atom(
  (get) => get(selectedTaskIdsAtom) !== null
);
