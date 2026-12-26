import type { ChecklistItem } from "./contract";

/** Whether two checklists have the same items in the same order, ticked or not. */
export function haveSameTexts(
  a: readonly ChecklistItem[],
  b: readonly ChecklistItem[]
): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => item.text === b[index]?.text)
  );
}

/** A checklist as another day of a repeating task starts with it. */
export const unticked = (checklist: ChecklistItem[]) =>
  checklist.map((item) => ({ ...item, done: false }));
