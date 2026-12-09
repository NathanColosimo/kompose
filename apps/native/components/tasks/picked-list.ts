import { atom } from "jotai";

/**
 * The task list on screen: "inbox", "today", "upcoming" or a tag's id. Held
 * outside the screen, so a window resized across the workspace's width,
 * which draws the screen again, keeps it. Kept until the app is closed.
 */
export const pickedListAtom = atom("inbox");

/**
 * Whether the phone layout's Tasks tab was the one open, kept as the window
 * crosses the workspace's width: widened from it, the workspace shows its
 * sidebar, on the same list, even where it would start hidden.
 */
export const onTasksTabAtom = atom(false);
