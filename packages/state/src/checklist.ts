import { haveSameTexts } from "@kompose/api/routers/task/checklist";
import type { ChecklistItem, Task } from "@kompose/api/routers/task/contract";

/**
 * "3/9" on a row: a task's checklist items and its subtasks counted
 * together, or null with neither.
 */
export function taskSteps(
  { checklist }: Pick<Task, "checklist">,
  subtasks?: { done: number; total: number }
): { done: number; total: number } | null {
  const total = checklist.length + (subtasks?.total ?? 0);
  if (total === 0) {
    return null;
  }
  return {
    done: checklist.filter((item) => item.done).length + (subtasks?.done ?? 0),
    total,
  };
}

/** An item's row. Its key stays with it while rows above come and go. */
export interface ItemRow extends ChecklistItem {
  key: string;
}

const countText = (list: ChecklistItem[], text: string) =>
  list.filter((item) => item.text === text).length;

let lastKey = 0;
/** An item that was in `before` keeps its key there. */
export function rowsFor(
  items: ChecklistItem[],
  before: ItemRow[] = []
): ItemRow[] {
  // Only their order tells items with the same words apart, so when one of
  // them came or went, none is known to be the one it was.
  const known = before.filter(
    ({ text }) => countText(before, text) === countText(items, text)
  );
  return items.map((item) => {
    const row = known.find(({ text }) => text === item.text);
    if (row) {
      known.splice(known.indexOf(row), 1);
      return { ...item, key: row.key };
    }
    lastKey += 1;
    return { ...item, key: String(lastKey) };
  });
}

/** An item is one line: pasted line breaks become spaces. */
export function oneLine(text: string): string {
  return text.replaceAll(/\s*\n\s*/gu, " ").trimStart();
}

/**
 * What an editor's rows write. A row whose text has been cleared can still be
 * on screen, and is not written. What is being typed in "Add item" is.
 */
export function writtenItems(
  rows: readonly ChecklistItem[],
  adding: string
): ChecklistItem[] {
  return [...rows, { done: false, text: adding }].flatMap((item) => {
    const text = item.text.trim();
    return text ? [{ done: item.done, text }] : [];
  });
}

export function sameItems(
  a: readonly ChecklistItem[],
  b: readonly ChecklistItem[]
): boolean {
  return (
    haveSameTexts(a, b) &&
    a.every((item, index) => item.done === b[index]?.done)
  );
}

interface ChecklistEdit {
  checklist?: ChecklistItem[];
}

/**
 * Keeps `sent`, the checklist that `write` saves, among an editor's edits
 * until that's answered: on the phone the task has it a render later. Then
 * it's no edit, and the list follows the task again. Refused, the list is as
 * it was `before`, with all that was typed. What's typed meanwhile stays, and
 * the `item` that was to leave comes back after it.
 *
 * Not in `mutate`'s own callbacks: a page built again meanwhile would never
 * get those.
 */
export function showWhileSaving(
  setEdits: (update: (edits: ChecklistEdit) => ChecklistEdit) => void,
  {
    before,
    item,
    sent,
    write,
  }: {
    /** The edit it takes the place of. */
    before?: ChecklistItem[];
    item?: ChecklistItem;
    sent: ChecklistItem[];
    write: Promise<unknown>;
  }
) {
  setEdits((edits) => ({ ...edits, checklist: sent }));
  const answer = (untouched?: ChecklistItem[], back: ChecklistItem[] = []) =>
    setEdits(({ checklist: shown = sent, ...rest }) => {
      const next = sameItems(shown, sent) ? untouched : [...shown, ...back];
      return next ? { ...rest, checklist: next } : rest;
    });
  // oxlint-disable-next-line promise/prefer-catch, promise/catch-or-return -- `catch` answers a refusal a step later, while the editor resizes
  write.then(
    () => answer(),
    () => answer(before, item && [item])
  );
}

/**
 * Whether a tick or a move saves at once, as a task's own checkbox does. Over
 * unsaved items it waits for Save with them, and so does a move on a
 * repeating task, where Save asks how far it goes.
 */
export function savesAtOnce(
  task: Pick<Task, "checklist" | "seriesMasterId">,
  shown: readonly ChecklistItem[],
  next: readonly ChecklistItem[]
): boolean {
  return (
    sameItems(shown, task.checklist) &&
    (task.seriesMasterId === null || haveSameTexts(next, task.checklist))
  );
}
