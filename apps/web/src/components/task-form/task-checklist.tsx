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
import { pasteOneLine, rowsOf } from "@/lib/one-line-field";
import { cn } from "@/lib/utils";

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

const alongTheList: Modifier = ({ transform }) => ({ ...transform, x: 0 });

// A text area, so that a long item wraps; Enter and pasted line breaks never
// break its one line.
export const FIELD =
  "field-sizing-content min-w-0 flex-1 resize-none wrap-anywhere bg-transparent py-1 phone:py-3 text-sm outline-none placeholder:text-muted-foreground";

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
  /** Make a subtask titled as an item, which then leaves the checklist. */
  onMakeSubtask?: (item: ChecklistItem) => void;
}) {
  const { items, notes } = readChecklist(description);
  const [rows, setRows] = useState(() => rowsFor(items));
  const [adding, setAdding] = useState("");
  const addRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  // Its own context, so a row's drag never reaches the calendar's, which
  // would drag the task the editor belongs to.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );

  // The checklist changed from outside the editor: a save on another device,
  // or the create popover's other tab handing its notes over.
  if (!sameItems(items, writtenItems(rows, adding))) {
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
                  if (!text) {
                    remove(row.key);
                    return;
                  }
                  changeRow(row.key, { text });
                }}
                onDone={(isDone) =>
                  changeRow(row.key, { done: isDone }, onArrange)
                }
                onEnter={() => addRef.current?.focus()}
                onMakeSubtask={
                  onMakeSubtask && row.text.trim()
                    ? () => {
                        onMakeSubtask({
                          done: row.done,
                          text: row.text.trim(),
                        });
                        remove(row.key, onArrange);
                      }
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
      <div className="flex items-start gap-2 px-1">
        <Plus
          aria-hidden
          className="text-muted-foreground mt-1.5 size-4 shrink-0"
          strokeWidth={1.75}
        />
        <textarea
          aria-label="Add checklist item"
          className={FIELD}
          onBlur={add}
          onChange={(event) => change(rows, oneLine(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) {
              return;
            }
            // Enter adds the item and leaves the field ready for the next.
            event.preventDefault();
            add();
          }}
          onPaste={pasteOneLine}
          placeholder={rows.length > 0 ? "Add item" : "Add checklist item"}
          ref={addRef}
          rows={rowsOf(adding, 32)}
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
        "group hover:bg-muted/50 focus-within:bg-muted/50 phone:flex-wrap phone:justify-end relative flex items-start gap-2 rounded-md px-1",
        isDragging && "bg-muted hover:bg-muted focus-within:bg-muted z-10"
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
        className="phone:mt-3.5 mt-1.5 rounded-full"
        onCheckedChange={(checked) => onDone(checked === true)}
      />
      <textarea
        aria-label="Checklist item"
        className={cn(
          FIELD,
          "phone:basis-24",
          row.done && "text-muted-foreground line-through"
        )}
        onBlur={onBlur}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) {
            return;
          }
          event.preventDefault();
          onEnter();
        }}
        onPaste={pasteOneLine}
        rows={rowsOf(row.text, 32)}
        value={row.text}
      />
      {/* On a phone the first two are 36px wide, and the handle's 44 reach the
          sheet's edge: the text keeps its room. Each says its width, as this
          box is sized by them and can't count index.css's percentage. */}
      <div className="phone:-mr-5 phone:-ml-2 phone:gap-0 phone:*:pl-2 phone:mt-0 mt-1.25 flex items-center gap-2">
        {onMakeSubtask ? (
          <button
            aria-label={`Make subtask: ${row.text}`}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 phone:min-w-9! shrink-0 rounded-sm p-0.5 opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:ring-2 pointer-coarse:opacity-100"
            data-make-subtask=""
            onClick={(event) => {
              // This row goes, and its focus with it. On to the next one's.
              const next = event.currentTarget
                .closest("li")
                ?.nextElementSibling?.querySelector<HTMLElement>(
                  "[data-make-subtask]"
                );
              onMakeSubtask();
              next?.focus();
            }}
            // Held, Enter would go down the list and turn every line into one.
            onKeyDown={(event) => {
              if (event.repeat && event.key === "Enter") {
                event.preventDefault();
              }
            }}
            title="Make subtask"
            type="button"
          >
            <ListTree className="size-3.5" />
          </button>
        ) : null}
        <button
          aria-label={`Remove ${row.text}`}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 phone:min-w-9! shrink-0 rounded-sm p-0.5 opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:ring-2 pointer-coarse:opacity-100"
          onClick={onRemove}
          type="button"
        >
          <X className="size-3.5" />
        </button>
        <button
          {...listeners}
          aria-keyshortcuts="ArrowUp ArrowDown"
          aria-label={`Reorder ${row.text}`}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 phone:min-w-11! shrink-0 cursor-grab touch-none rounded-sm p-0.5 outline-none focus-visible:ring-2 active:cursor-grabbing"
          onKeyDown={handleHandleKey}
          ref={setActivatorNodeRef}
          title="Drag, or press ↑ or ↓, to reorder"
          type="button"
        >
          <GripVertical className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
