import { atom } from "jotai";
import { selectedTaskIdsAtom } from "./task-selection";

const listAtom = atom("inbox");

/**
 * The task list on screen: "inbox", "today", "upcoming" or a tag's id.
 * Held outside the Tasks screen, so the workspace's rail of lists picks it
 * and a window resized across the workspace's width, which draws the
 * screen again, keeps it. Kept until the app is closed. Another list ends the
 * selection: Delete would reach tasks that aren't on screen.
 */
export const pickedListAtom = atom(
  (get) => get(listAtom),
  (get, set, list: string) => {
    if (list !== get(listAtom)) {
      set(selectedTaskIdsAtom, null);
      set(listAtom, list);
    }
  }
);

/**
 * What is typed in the Tasks screen's search field, null while it is
 * closed. Held outside the screen so the workspace's rail can end a search:
 * a list picked there is shown, not the results.
 */
export const taskSearchAtom = atom<string | null>(null);
