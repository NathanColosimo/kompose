import { atom } from "jotai";

export const BASE_LISTS = ["inbox", "today", "upcoming"] as const;
export type BaseList = (typeof BASE_LISTS)[number];
export const LIST_NAMES: Record<BaseList, string> = {
  inbox: "Inbox",
  today: "Today",
  upcoming: "Upcoming",
};

/** A tag deleted while its list is open leaves the inbox on screen. */
export function selectedList(
  picked: string,
  tags: { id: string; name: string }[]
) {
  const base = BASE_LISTS.find((id) => id === picked);
  if (base) {
    return { id: base, name: LIST_NAMES[base] };
  }
  return (
    tags.find((tag) => tag.id === picked) ?? {
      id: "inbox",
      name: LIST_NAMES.inbox,
    }
  );
}

/**
 * The task list on screen: "inbox", "today", "upcoming" or a tag's id.
 * Held outside the Tasks screen, so the workspace's rail of lists picks it
 * and a window resized across the workspace's width, which draws the
 * screen again, keeps it. Kept until the app is closed.
 */
export const pickedListAtom = atom("inbox");

/** The list a finger is on, in the chips or the rail: built before it lifts. */
export const pressedListAtom = atom<string | null>(null);

/**
 * What is typed in the Tasks screen's search field, null while it is
 * closed. Held outside the screen so the workspace's rail can end a search:
 * a list picked there is shown, not the results.
 */
export const taskSearchAtom = atom<string | null>(null);

/** A rail pick, shortcut or Today link leaves search to show the picked list. */
export const showListAtom = atom(null, (_get, set, list: string) => {
  set(pickedListAtom, list);
  set(taskSearchAtom, null);
});

export const isTaskCardOpenAtom = atom(false);

/** A new task is being typed, or the tasks are being searched. */
export const isTaskListInUseAtom = atom(
  (get) => get(isTaskCardOpenAtom) || get(taskSearchAtom) !== null
);
