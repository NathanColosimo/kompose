import { atom } from "jotai";

/**
 * The tasks picked while selecting on the Tasks tab, by ID; null when not
 * selecting. An atom and not the screen's own state because the tab layout
 * reads it too: the tab bar gives its place to the selection's toolbar.
 */
export const selectedTaskIdsAtom = atom<ReadonlySet<string> | null>(null);

export const isSelectingTasksAtom = atom(
  (get) => get(selectedTaskIdsAtom) !== null
);
