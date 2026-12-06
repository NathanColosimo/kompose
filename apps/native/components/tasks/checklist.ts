/** One line of a task's checklist. */
export interface ChecklistItem {
  done: boolean;
  text: string;
}

/**
 * A Markdown task item: "- [ ] Book flights", "- [x] Renew passport". The
 * text is everything after the one space that follows the box, kept as it
 * is, so an item reads back exactly as it was written. A box with no text
 * is not an item.
 */
const ITEM_LINE = /^\s*[-*] \[(?<box>[ xX])\] (?<text>.+)$/u;
const LINE_BREAK = /\r?\n/u;

function readItem(line: string): ChecklistItem | null {
  const { box, text } = ITEM_LINE.exec(line)?.groups ?? {};
  return box === undefined || text === undefined
    ? null
    : { done: box !== " ", text };
}

/** Whether the first line with anything on it is a task item. */
function startsWithItem(lines: string[]) {
  return readItem(lines.find((line) => line !== "") ?? "") !== null;
}

/**
 * A task's checklist and the rest of its notes. A task has one text for
 * both, its `description`: the checklist is the Markdown task items the
 * text starts with, which the web shows as they are, and the notes are
 * everything under them. A task item further down is part of the notes,
 * so a line typed in the notes stays where it was typed.
 */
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
 * The `description` for a checklist and notes: the items, a line each,
 * then the notes. A blank line parts them, and comes before notes that
 * start with a task item of their own when there is no checklist, so that
 * `readChecklist` gives the same items and notes back.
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

/** How much of a task's checklist is ticked, or null when it has none. */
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

/** `description` with its notes replaced and its checklist kept. */
export function withNotes(description: string, notes: string): string {
  return writeChecklist(readChecklist(description).items, notes);
}
