"use client";

import type { DragEndEvent, Modifier } from "@dnd-kit/core";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { ChecklistItem } from "@kompose/state/checklist";
import {
  oneLine,
  readChecklist,
  sameItems,
  writeChecklist,
  writtenItems,
} from "@kompose/state/checklist";
import { GripVertical, ListTree, Plus, X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/** An item's row. Its key stays with it while rows above come and go. */
interface Row extends ChecklistItem {
  key: string;
}

let lastKey = 0;
/** An item that is in `rows` keeps its row, so a field in use stays. */
function rowsFor(items: ChecklistItem[], rows: Row[] = []): Row[] {
  const free = [...rows];
  return items.map((item) => {
    const index = free.findIndex((row) => sameItems([row], [item]));
    const [kept] = index === -1 ? [] : free.splice(index, 1);
    if (kept) {
      return kept;
    }
    lastKey += 1;
    return { ...item, key: String(lastKey) };
  });
}

/**
 * Once the press that took the focus is over: what it's on, such as Save,
 * would move up from under it and miss the click.
 */
function afterPress(then: () => void) {
  if (document.querySelector(":active")) {
    // Captured: after a drag, dnd-kit stops the click from getting here.
    window.addEventListener("click", then, { capture: true, once: true });
  } else {
    then();
  }
}

const alongTheList: Modifier = ({ transform }) => ({ ...transform, x: 0 });

const FIELD =
  "min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground";

/**
 * The checklist a task's notes start with (`@kompose/state/checklist`), as
 * rows to tick, edit, remove and drag, above the notes field.
 */
export function TaskChecklist({
  description,
  onArrange,
  onChange,
  onMakeSubtask,
}: {
  description: string;
  /** As `onChange`, for an item ticked or moved to another place. */
  onArrange: (description: string) => void;
  onChange: (description: string) => void;
  /** Make a subtask titled as an item, which leaves the list: `description`. */
  onMakeSubtask?: (item: ChecklistItem, description: string) => void;
}) {
  const { items, notes } = readChecklist(description);
  const [rows, setRows] = useState(() => rowsFor(items));
  const [adding, setAdding] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  // Its own context, so a row's drag never reaches the calendar's, which
  // would drag the task the editor belongs to.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );

  // The checklist changed from outside the editor: a save on another device,
  // the create popover's other tab handing its notes over, or an item whose
  // subtask failed. What is being typed in "Add item" stays there.
  if (!sameItems(items, writtenItems(rows, adding))) {
    const isAdding = sameItems(items.slice(-1), writtenItems([], adding));
    const nextRows = rowsFor(isAdding ? items.slice(0, -1) : items, rows);
    // A field cleared to be typed in anew stays too.
    const blank = rows.findIndex((row) => !row.text.trim());
    if (blank !== -1) {
      nextRows.splice(blank, 0, ...rows.slice(blank, blank + 1));
    }
    setRows(nextRows);
    if (!isAdding) {
      setAdding("");
    }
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

  function remove(key: string, tell = onChange) {
    change(
      rows.filter((row) => row.key !== key),
      adding,
      tell
    );
  }

  function add() {
    const text = adding.trim();
    change(text ? [...rows, ...rowsFor([{ done: false, text }])] : rows, "");
  }

  function move(from: number, to: number, tell = onArrange) {
    if (to < 0 || to >= rows.length || from === to) {
      return;
    }
    change(arrayMove(rows, from, to), adding, tell);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over) {
      return;
    }
    move(
      rows.findIndex((row) => row.key === active.id),
      rows.findIndex((row) => row.key === over.id)
    );
  }

  const done = items.filter((item) => item.done).length;
  return (
    <section
      aria-labelledby={rows.length > 0 ? headingId : undefined}
      data-checklist=""
    >
      {rows.length > 0 ? (
        <h3
          className="text-muted-foreground mb-1 flex gap-1.5 text-xs font-medium"
          id={headingId}
        >
          Checklist
          <span className="tabular-nums">
            {done}/{items.length}
          </span>
        </h3>
      ) : null}
      <DndContext
        collisionDetection={closestCenter}
        modifiers={[alongTheList]}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext
          items={rows.map((row) => row.key)}
          strategy={verticalListSortingStrategy}
        >
          <ul>
            {rows.map((row, index) => (
              <ChecklistRow
                key={row.key}
                onBlur={() => {
                  const text = row.text.trim();
                  if (text) {
                    changeRow(row.key, { text });
                    return;
                  }
                  afterPress(() =>
                    setRows((current) =>
                      current.filter((each) => each.key !== row.key)
                    )
                  );
                }}
                onDone={(isDone) =>
                  changeRow(row.key, { done: isDone }, onArrange)
                }
                onEnter={() => addRef.current?.focus()}
                onMakeSubtask={
                  onMakeSubtask && row.text.trim()
                    ? () =>
                        remove(row.key, (left) =>
                          onMakeSubtask(
                            { done: row.done, text: row.text.trim() },
                            left
                          )
                        )
                    : undefined
                }
                onMove={(by) => move(index, index + by)}
                onRemove={() => remove(row.key)}
                onText={(text) => changeRow(row.key, { text: oneLine(text) })}
                row={row}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div className="flex items-center gap-2 px-1">
        <Plus
          aria-hidden
          className="text-muted-foreground size-4 shrink-0"
          strokeWidth={1.75}
        />
        <input
          aria-label="Add checklist item"
          className={FIELD}
          onChange={(event) => change(rows, oneLine(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) {
              return;
            }
            // Enter adds the item and leaves the field ready for the next.
            event.preventDefault();
            add();
          }}
          placeholder={rows.length > 0 ? "Add item" : "Add checklist item"}
          ref={addRef}
          value={adding}
        />
      </div>
    </section>
  );
}

function ChecklistRow({
  onBlur,
  onDone,
  onEnter,
  onMakeSubtask,
  onMove,
  onRemove,
  onText,
  row,
}: {
  onBlur: () => void;
  onDone: (done: boolean) => void;
  onEnter: () => void;
  onMakeSubtask?: () => void;
  /** One place up (-1) or down (1). */
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onText: (text: string) => void;
  row: Row;
}) {
  const {
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: row.key });

  function handleHandleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key] as -1 | 1 | undefined;
    if (!by) {
      return;
    }
    event.preventDefault();
    // Moving its row can take the handle out of the document and back,
    // which drops its focus.
    const handle = event.currentTarget;
    flushSync(() => onMove(by));
    handle.focus();
  }

  return (
    <li
      className={cn(
        "group hover:bg-muted/50 focus-within:bg-muted/50 relative flex items-center gap-2 rounded-md px-1",
        isDragging && "bg-muted z-10"
      )}
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(0, ${Math.round(transform.y)}px, 0)`
          : undefined,
        transition,
      }}
    >
      <Checkbox
        aria-label={`Done: ${row.text}`}
        checked={row.done}
        className="rounded-full"
        onCheckedChange={(checked) => onDone(checked === true)}
      />
      <input
        aria-label="Checklist item"
        className={cn(FIELD, row.done && "text-muted-foreground line-through")}
        onBlur={onBlur}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) {
            return;
          }
          event.preventDefault();
          onEnter();
        }}
        value={row.text}
      />
      {onMakeSubtask ? (
        <button
          aria-label={`Make subtask: ${row.text}`}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 rounded-sm p-0.5 opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:ring-2"
          onClick={onMakeSubtask}
          title="Make subtask"
          type="button"
        >
          <ListTree className="size-3.5" />
        </button>
      ) : null}
      <button
        aria-label={`Remove ${row.text}`}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 rounded-sm p-0.5 opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:ring-2"
        onClick={onRemove}
        type="button"
      >
        <X className="size-3.5" />
      </button>
      <button
        {...listeners}
        aria-keyshortcuts="ArrowUp ArrowDown"
        aria-label={`Reorder ${row.text}`}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 cursor-grab touch-none rounded-sm p-0.5 outline-none focus-visible:ring-2 active:cursor-grabbing"
        onKeyDown={handleHandleKey}
        ref={setActivatorNodeRef}
        title="Drag, or press ↑ or ↓, to reorder"
        type="button"
      >
        <GripVertical className="size-3.5" />
      </button>
    </li>
  );
}
