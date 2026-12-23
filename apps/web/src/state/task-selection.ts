import { atom, useAtomValue } from "jotai";
import { useMemo } from "react";
import type { SidebarLeftViewSelection } from "./sidebar";
import { sidebarLeftViewSelectionAtom } from "./sidebar";

type SelectionQuestion = "day" | "delete";

interface TaskSelection {
  /** Where Shift extends from, and what is selected besides that range. */
  anchor: { id: string; others: ReadonlySet<string> };
  /** What the list's heading asks about them. */
  asks?: SelectionQuestion | null;
  ids: ReadonlySet<string>;
  /** The list they were selected in. Another one starts with none. */
  list: SidebarLeftViewSelection;
}

const NONE: ReadonlySet<string> = new Set();

const storedSelectionAtom = atom<TaskSelection | null>(null);

const selectionAtom = atom(
  (get) => {
    const stored = get(storedSelectionAtom);
    return stored?.list === get(sidebarLeftViewSelectionAtom) ? stored : null;
  },
  (get, set, selection: Omit<TaskSelection, "list">) =>
    set(
      storedSelectionAtom,
      selection.ids.size === 0
        ? null
        : { ...selection, list: get(sidebarLeftViewSelectionAtom) }
    )
);

/** Empty when not selecting. */
export const selectedTaskIdsAtom = atom(
  (get) => get(selectionAtom)?.ids ?? NONE,
  (_get, set, ids: readonly string[]) =>
    set(selectionAtom, {
      anchor: { id: ids[0] ?? "", others: NONE },
      ids: new Set(ids),
    })
);

/** Their new day, or whether to delete them. It's over when the selection is. */
export const askSelectedAtom = atom(
  (get) => get(selectionAtom)?.asks ?? null,
  (get, set, asks: SelectionQuestion | null) => {
    const selection = get(selectionAtom);
    if (selection) {
      set(selectionAtom, { ...selection, asks });
    }
  }
);

/** Draws a row again only when its own task is selected or taken off. */
export function useIsTaskSelected(id: string) {
  return useAtomValue(
    useMemo(() => atom((get) => get(selectedTaskIdsAtom).has(id)), [id])
  );
}

export const toggleTaskSelectedAtom = atom(null, (get, set, id: string) => {
  const ids = new Set(get(selectedTaskIdsAtom));
  if (!ids.delete(id)) {
    ids.add(id);
  }
  set(selectionAtom, { anchor: { id, others: ids }, ids });
});

/** Selects from the row last selected, or from `from`, to `to`. */
export const extendTaskSelectionAtom = atom(
  null,
  (
    get,
    set,
    { from, rows, to }: { from: string; rows: string[]; to: string }
  ) => {
    const anchor = get(selectionAtom)?.anchor ?? { id: from, others: NONE };
    const end = rows.indexOf(to);
    const start = rows.includes(anchor.id) ? rows.indexOf(anchor.id) : end;
    const range = rows.slice(Math.min(start, end), Math.max(start, end) + 1);
    set(selectionAtom, { anchor, ids: new Set([...anchor.others, ...range]) });
  }
);

/** Takes off the tasks that aren't in the list any more: nobody sees them. */
export const keepListedSelectedAtom = atom(
  null,
  (get, set, listed: readonly string[]) => {
    const selection = get(selectionAtom);
    if (!selection) {
      return;
    }
    const ids = new Set(listed.filter((id) => selection.ids.has(id)));
    if (ids.size < selection.ids.size) {
      set(selectionAtom, { ...selection, ids });
    }
  }
);
