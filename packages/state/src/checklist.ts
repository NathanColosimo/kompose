export interface ChecklistItem {
  done: boolean;
  text: string;
}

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

export function checklistProgress(
  description: string | null
): { done: number; total: number } | null {
  const { items } = readChecklist(description ?? "");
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
  const items = adding.trim() ? [...rows, { done: false, text: adding }] : rows;
  return items.flatMap(({ done, text }) =>
    text.trim() ? [{ done, text }] : []
  );
}

export function sameItems(
  a: readonly ChecklistItem[],
  b: readonly ChecklistItem[]
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.text === b[index]?.text && item.done === b[index]?.done
    )
  );
}

/**
 * `description` without its first item like `item`, or null when it has
 * none: the item may have been added or reworded in an unsaved draft. One
 * with the same text and tick comes first; the tick may be the draft's.
 */
export function withoutItem(
  description: string | null,
  item: ChecklistItem
): string | null {
  const { items, notes } = readChecklist(description ?? "");
  const sameText = (saved: ChecklistItem) => saved.text.trim() === item.text;
  const same = items.findIndex(
    (saved) => sameText(saved) && saved.done === item.done
  );
  const index = same === -1 ? items.findIndex(sameText) : same;
  if (index === -1) {
    return null;
  }
  return writeChecklist(items.toSpliced(index, 1), notes);
}
