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

/** An item taken out of a checklist. */
export interface TakenItem {
  /** The text of the items over it, to put it back under. */
  above: string[];
  item: ChecklistItem;
}

/** Of two items with the same text, the one ticked or not as `item` is. */
function indexOfItem(items: ChecklistItem[], { done, text }: ChecklistItem) {
  const hasText = (item: ChecklistItem) => item.text.trim() === text;
  const index = items.findIndex((item) => hasText(item) && item.done === done);
  return index === -1 ? items.findIndex(hasText) : index;
}

export function takenItem(description: string, item: ChecklistItem): TakenItem {
  const { items } = readChecklist(description);
  const above = items.slice(0, indexOfItem(items, item));
  return { above: above.map(({ text }) => text), item };
}

/** Under the last of the items it was under, however the list has changed. */
export function withItem(
  description: string,
  { above, item }: TakenItem
): string {
  const { items, notes } = readChecklist(description);
  const index = items.findLastIndex(({ text }) => above.includes(text)) + 1;
  return writeChecklist(items.toSpliced(index, 0, item), notes);
}

/** `description` itself if no item has this text. */
export function withoutItem(description: string, item: ChecklistItem): string {
  const { items, notes } = readChecklist(description);
  const index = indexOfItem(items, item);
  return index === -1
    ? description
    : writeChecklist(items.toSpliced(index, 1), notes);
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
