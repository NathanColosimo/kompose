import { atom } from "jotai";

/**
 * The task list on screen: "inbox", "today", "upcoming" or a tag's id.
 * Held outside the Tasks screen, so the workspace's rail of lists picks it
 * and a window resized across the workspace's width, which draws the
 * screen again, keeps it. Kept until the app is closed.
 */
export const pickedListAtom = atom("inbox");

/**
 * What is typed in the Tasks screen's search field, null while it is
 * closed. Held outside the screen so the workspace's rail can end a search:
 * a list picked there is shown, not the results.
 */
export const taskSearchAtom = atom<string | null>(null);

export const isTaskCardOpenAtom = atom(false);

/** A new task is being typed, or the tasks are being searched. */
export const isTaskListInUseAtom = atom(
  (get) => get(isTaskCardOpenAtom) || get(taskSearchAtom) !== null
);
