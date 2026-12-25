import { haveSameTexts } from "@kompose/api/routers/task/checklist";
import type { ChecklistItem, Task } from "@kompose/api/routers/task/contract";

/**
 * A Markdown task item: "- [ ] Book flights". The text after the box's one
 * space is kept as it is. A box with no text is not an item.
 */
const ITEM_LINE = /^\s*[-*] \[(?<box>[ xX])\] (?<text>.+)$/u;
const LINE_BREAK = /\r?\n/u;

function readItem(line: string): ChecklistItem | null {
  const { box, text } = ITEM_LINE.exec(line)?.groups ?? {};
  return box === undefined || text === undefined
    ? null
    : { done: box !== " ", text };
}

function startsWithItem(lines: string[]) {
  return readItem(lines.find((line) => line !== "") ?? "") !== null;
}

/** Only the items `description` starts with: one further down is notes. */
export function readChecklist(description: string): {
  items: ChecklistItem[];
  notes: string;
} {
  const lines = description.split(LINE_BREAK);
  const items: ChecklistItem[] = [];
  for (const line of lines) {
    const item = readItem(line);
    if (!item) {
      break;
    }
    items.push(item);
  }
  const notes = lines.slice(items.length);
  // The blank line `writeChecklist` puts over the notes isn't theirs.
  if (notes[0] === "" && (items.length > 0 || startsWithItem(notes.slice(1)))) {
    notes.shift();
  }
  return { items, notes: notes.join("\n") };
}

/**
 * A blank line parts items and notes, and comes before notes that start with
 * a task item when there is no checklist, so `readChecklist` reads them back.
 */
export function writeChecklist(
  items: readonly ChecklistItem[],
  notes: string
): string {
  const lines = items.map(
    (item) => `- [${item.done ? "x" : " "}] ${item.text}`
  );
  if (notes === "") {
    return lines.join("\n");
  }
  const isParted = items.length > 0 || startsWithItem(notes.split(LINE_BREAK));
  return [...lines, ...(isParted ? [""] : []), notes].join("\n");
}

/** "2/5" on a row or a calendar block, or null with no checklist. */
export function checklistProgress(
  items: readonly ChecklistItem[]
): { done: number; total: number } | null {
  if (items.length === 0) {
    return null;
  }
  return {
    done: items.filter((item) => item.done).length,
    total: items.length,
  };
}

export function withNotes(description: string, notes: string): string {
  return writeChecklist(readChecklist(description).items, notes);
}

/** An item is one line: pasted line breaks become spaces. */
export function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/gu, " ").trimStart();
}

/**
 * What an editor's rows write. A row whose text has been cleared is on screen
 * until its field is left, and is not written. What is being typed in "Add
 * item" is.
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
