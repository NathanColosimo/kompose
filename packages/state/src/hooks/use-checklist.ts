import { useState } from "react";
import type { ChecklistItem } from "../checklist";
import { checklistLine, readChecklist, writeChecklist } from "../checklist";
import { movedTo } from "../moved-to";

/** An item's row. Its key stays with it while rows above come and go. */
interface Row extends ChecklistItem {
  key: string;
}

let lastKey = 0;
function rowsFor(items: ChecklistItem[]): Row[] {
  return items.map((item) => {
    lastKey += 1;
    return { ...item, key: String(lastKey) };
  });
}

// A row whose text has been cleared is on screen until its field is left,
// and is not written. What is being typed in "Add item" is.
function writtenItems(rows: Row[], adding: string): ChecklistItem[] {
  const items = adding.trim() ? [...rows, { done: false, text: adding }] : rows;
  return items.flatMap(({ done, text }) =>
    text.trim() ? [{ done, text }] : []
  );
}

export function useChecklist({
  description,
  onChange,
  onArrange = onChange,
}: {
  description: string;
  /** As `onChange`, for an item ticked or dragged to another place. */
  onArrange?: (description: string) => void;
  onChange: (description: string) => void;
}) {
  const { items, notes } = readChecklist(description);
  const [rows, setRows] = useState(() => rowsFor(items));
  const [adding, setAdding] = useState("");

  // The checklist changed from outside this card: the task was changed on
  // another device while its page was open.
  const written = writtenItems(rows, adding);
  if (
    items.length !== written.length ||
    items.some(
      (item, index) =>
        item.text !== written[index]?.text || item.done !== written[index]?.done
    )
  ) {
    setRows(rowsFor(items));
    setAdding("");
  }

  function change(nextRows: Row[], nextAdding: string, tell = onChange) {
    setRows(nextRows);
    setAdding(nextAdding);
    const next = writeChecklist(writtenItems(nextRows, nextAdding), notes);
    if (next !== description) {
      tell(next);
    }
  }

  function changeRow(
    key: string,
    changed: Partial<ChecklistItem>,
    tell = onChange
  ) {
    change(
      rows.map((row) => (row.key === key ? { ...row, ...changed } : row)),
      adding,
      tell
    );
  }

  function add() {
    const text = adding.trim();
    change(text ? [...rows, ...rowsFor([{ done: false, text }])] : rows, "");
  }

  function remove(key: string) {
    change(
      rows.filter((row) => row.key !== key),
      adding
    );
  }
  return {
    rows,
    adding,
    add,
    remove,
    notes,
    done: items.filter((item) => item.done).length,
    total: items.length,
    typeItem: (text: string) => change(rows, checklistLine(text)),
    edit: (key: string, text: string) =>
      changeRow(key, { text: checklistLine(text) }),
    finish: (row: Row) =>
      row.text.trim()
        ? changeRow(row.key, { text: row.text.trim() })
        : remove(row.key),
    tick: (row: Row) => changeRow(row.key, { done: !row.done }, onArrange),
    move: ({ from, to }: { from: number; to: number }) =>
      change(movedTo(rows, from, to), adding, onArrange),
  };
}
