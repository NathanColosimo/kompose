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
import type { ChecklistItem, Task } from "@kompose/api/routers/task/contract";
import {
  clampSubtaskDate,
  isSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { ItemRow } from "@kompose/state/checklist";
import {
  oneLine,
  rowsFor,
  sameItems,
  writtenItems,
} from "@kompose/state/checklist";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { subtaskWhen } from "@kompose/state/subtasks";
import { formatDue } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarPlus,
  ChevronRight,
  GripVertical,
  ListChecks,
  Plus,
  X,
} from "lucide-react";
import type { ClipboardEvent, KeyboardEvent, ReactNode } from "react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Temporal } from "temporal-polyfill";
import { EditorFold, EditorLine, HUNG, rowsOf } from "@/components/editor-line";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { cn } from "@/lib/utils";

/** Up and down only, and never out of its list. */
const alongTheList: Modifier = ({
  containerNodeRect: list,
  draggingNodeRect: row,
  transform,
}) => ({
  ...transform,
  x: 0,
  y:
    list && row
      ? Math.max(
          list.top - row.top,
          Math.min(transform.y, list.bottom - row.bottom)
        )
      : transform.y,
});

// A text area, so that a long step wraps; Enter and pasted line breaks never
// break its one line.
const FIELD =
  "field-sizing-content min-w-0 flex-1 resize-none wrap-anywhere bg-transparent py-1 outline-none placeholder:text-muted-foreground";

/** On a row that's pointed at or typed in. Out of reach until then, for a finger too. */
const ACTION =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 pointer-events-none flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm opacity-0 outline-none group-focus-within/step:pointer-events-auto group-focus-within/step:opacity-100 group-hover/step:pointer-events-auto group-hover/step:opacity-100 focus-visible:ring-2 data-[state=open]:opacity-100 [&>svg]:size-3.5";

/**
 * Pasted lines go in as one, typed as the browser would: a value changed on
 * its way in moves the cursor to the end and can't be undone.
 */
export function pasteOneLine(event: ClipboardEvent<HTMLTextAreaElement>) {
  const text = event.clipboardData.getData("text/plain");
  if (text.includes("\n")) {
    event.preventDefault();
    document.execCommand("insertText", false, oneLine(text));
  }
}

/**
 * A task's subtasks and checklist as one list of steps: a step with a day is
 * a subtask, a task of its own. The checklist comes last, as what's added
 * goes to its end.
 */
export function TaskSteps({
  items,
  onChange,
  onArrange = onChange,
  onMakeSubtask,
  onOpen,
  parent,
  subtasks = [],
}: {
  items: ChecklistItem[];
  /** Instead of `onChange`, for an item ticked or moved to another place. */
  onArrange?: (items: ChecklistItem[]) => void;
  onChange: (items: ChecklistItem[]) => void;
  /** For a task that can have subtasks. `items` are those that stay. */
  onMakeSubtask?: (
    item: ChecklistItem,
    day: Temporal.PlainDate | null,
    items: ChecklistItem[]
  ) => void;
  onOpen?: (taskId: string) => void;
  /** The task, once it exists. */
  parent?: Task;
  subtasks?: Task[];
}) {
  const { reorderSubtasks, updateTask } = useTaskMutations();
  const today = useAtomValue(todayPlainDateAtom);
  const [rows, setRows] = useState(() => rowsFor(items));
  const [adding, setAdding] = useState("");
  const addRef = useRef<HTMLTextAreaElement>(null);
  // What's ticked while the editor is open stays where it is.
  const [folded] = useState(
    () =>
      new Set([
        ...subtasks
          .filter(({ status }) => status === "done")
          .map(({ id }) => id),
        ...rows.filter(({ done }) => done).map(({ key }) => key),
      ])
  );
  const [showsDone, setShowsDone] = useState(false);
  // The checklist changed on another device, or a tick here was refused.
  if (!sameItems(items, writtenItems(rows, adding))) {
    setRows(rowsFor(items, rows));
    setAdding("");
  }
  const shownSubtasks = subtasks.filter(
    ({ id, status }) => showsDone || status !== "done" || !folded.has(id)
  );
  const shownRows = rows.filter(
    ({ done, key }) => showsDone || !(done && folded.has(key))
  );
  // Fewer than at first, once one is unticked or removed.
  const foldedCount =
    subtasks.filter(({ id, status }) => status === "done" && folded.has(id))
      .length + rows.filter(({ done, key }) => done && folded.has(key)).length;
  const total = subtasks.length + items.length;
  const doneCount =
    subtasks.filter(({ status }) => status === "done").length +
    items.filter((item) => item.done).length;

  function change(nextRows: ItemRow[], nextAdding: string, tell = onChange) {
    setRows(nextRows);
    setAdding(nextAdding);
    const next = writtenItems(nextRows, nextAdding);
    if (!sameItems(next, items)) {
      tell(next);
    }
  }

  function changeRow(changed: ItemRow, tell = onChange) {
    change(
      rows.map((row) => (row.key === changed.key ? changed : row)),
      adding,
      tell
    );
  }

  const without = (key: string) => rows.filter((row) => row.key !== key);

  function moveItem(from: string, to: string) {
    const keys = rows.map(({ key }) => key);
    change(
      arrayMove(rows, keys.indexOf(from), keys.indexOf(to)),
      adding,
      onArrange
    );
  }

  function moveSubtask(from: string, to: string) {
    const ids = subtasks.map(({ id }) => id);
    if (parent) {
      reorderSubtasks.mutate({
        parentTaskId: parent.id,
        subtaskIds: arrayMove(ids, ids.indexOf(from), ids.indexOf(to)),
      });
    }
  }

  /**
   * Gives a step a day, or none, and so makes it a subtask. The list is saved
   * with it as it's left here: undone by Cancel, it would have the step twice.
   */
  const planner = (
    item: ChecklistItem,
    nextRows: ItemRow[],
    nextAdding: string
  ) =>
    parent && onMakeSubtask && item.text.trim() ? (
      <DatePicker
        isDisabled={(startDate) =>
          !isSubtaskInsideParent(
            { blocks: [], dueDate: null, startDate },
            parent
          )
        }
        month={clampSubtaskDate(today, parent)}
        noneLabel="Subtask without a day"
        note={parent.dueDate && formatDue(parent.dueDate, today)}
        onChange={(day) => {
          change(nextRows, nextAdding, (left) =>
            onMakeSubtask({ ...item, text: item.text.trim() }, day, left)
          );
          // Its row goes, and the focus with it.
          addRef.current?.focus();
        }}
        value={null}
      >
        <button
          aria-label={`Plan ${item.text}`}
          className={ACTION}
          title="Give it a day"
          type="button"
        >
          <CalendarPlus />
        </button>
      </DatePicker>
    ) : null;

  return (
    <section aria-label="Steps" data-steps="">
      {folded.size > 0 || subtasks.length > 0 ? (
        <EditorLine icon={<ListChecks />}>
          <span className="min-h-7 content-center">
            {doneCount > 0 ? `${doneCount} of ${total}` : total}{" "}
            {total === 1 ? "step" : "steps"}
            {doneCount > 0 ? " done" : null}
          </span>
          {foldedCount > 0 ? (
            <EditorFold
              isOpen={showsDone}
              onToggle={() => setShowsDone(!showsDone)}
              what={`${foldedCount} done`}
            />
          ) : null}
        </EditorLine>
      ) : null}
      <SortableSteps
        ids={shownSubtasks.map(({ id }) => id)}
        onMove={moveSubtask}
      >
        {shownSubtasks.map((subtask, index) => {
          const isDone = subtask.status === "done";
          const title = subtask.title || "(No title)";
          return (
            <StepRow
              done={isDone}
              id={subtask.id}
              key={subtask.id}
              name={title}
              neighbors={[
                shownSubtasks[index - 1]?.id,
                shownSubtasks[index + 1]?.id,
              ]}
              onDone={(nextDone) =>
                updateTask.mutate({
                  id: subtask.id,
                  scope: "this",
                  task: { status: nextDone ? "done" : "todo" },
                })
              }
              onMove={(to) => moveSubtask(subtask.id, to)}
            >
              <button
                aria-label={`Open ${title}`}
                className="focus-visible:ring-ring/50 flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-sm py-1 text-left outline-none focus-visible:ring-2"
                onClick={() => onOpen?.(subtask.id)}
                type="button"
              >
                <span
                  className={cn(
                    "min-w-0 flex-1 wrap-anywhere",
                    isDone && "text-muted-foreground line-through"
                  )}
                >
                  {title}
                </span>
                <span className="text-muted-foreground -mr-1 flex h-5 shrink-0 items-center gap-1 text-xs tabular-nums">
                  {subtaskWhen(subtask, today)}
                  <ChevronRight aria-hidden className="size-3.5" />
                </span>
              </button>
            </StepRow>
          );
        })}
      </SortableSteps>
      <SortableSteps ids={shownRows.map(({ key }) => key)} onMove={moveItem}>
        {shownRows.map((row, index) => (
          <StepRow
            done={row.done}
            id={row.key}
            key={row.key}
            name={row.text}
            neighbors={[shownRows[index - 1]?.key, shownRows[index + 1]?.key]}
            onDone={(nextDone) =>
              changeRow({ ...row, done: nextDone }, onArrange)
            }
            onMove={(to) => moveItem(row.key, to)}
          >
            <textarea
              aria-label="Step"
              className={cn(
                FIELD,
                row.done && "text-muted-foreground line-through"
              )}
              onChange={(event) =>
                changeRow({ ...row, text: oneLine(event.target.value) })
              }
              onKeyDown={(event) => {
                if (event.key === "Backspace" && !row.text) {
                  event.preventDefault();
                  addRef.current?.focus();
                  change(without(row.key), adding);
                } else if (
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  addRef.current?.focus();
                }
              }}
              onPaste={pasteOneLine}
              rows={rowsOf(row.text)}
              value={row.text}
            />
            {planner(row, without(row.key), adding)}
            <button
              aria-label={`Remove ${row.text}`}
              className={cn(ACTION, "-mr-1.5")}
              onClick={() => change(without(row.key), adding)}
              title="Remove"
              type="button"
            >
              <X />
            </button>
          </StepRow>
        ))}
      </SortableSteps>
      <div className="group/step relative flex items-start">
        <span aria-hidden className={HUNG}>
          <Plus />
        </span>
        <textarea
          aria-label="Add step"
          // Alone in the list, it has just been asked for.
          autoFocus={total === 0}
          className={FIELD}
          onChange={(event) => change(rows, oneLine(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) {
              return;
            }
            // Enter adds the step and leaves the field ready for the next.
            event.preventDefault();
            const field = event.currentTarget;
            const text = adding.trim();
            flushSync(() =>
              change(
                text ? [...rows, ...rowsFor([{ done: false, text }])] : rows,
                ""
              )
            );
            field.scrollIntoView({ block: "nearest" });
          }}
          onPaste={pasteOneLine}
          placeholder="Add step"
          ref={addRef}
          rows={rowsOf(adding)}
          value={adding}
        />
        {planner({ done: false, text: adding }, rows, "")}
      </div>
    </section>
  );
}

/**
 * Its own context, so a row's drag never reaches the calendar's, which would
 * drag the task the editor belongs to.
 */
function SortableSteps({
  children,
  ids,
  onMove,
}: {
  children: ReactNode;
  ids: string[];
  /** Put a step in another's place. */
  onMove: (from: string, to: string) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  return (
    <DndContext
      collisionDetection={closestCenter}
      modifiers={[alongTheList]}
      onDragEnd={({ active, over }: DragEndEvent) => {
        if (over && over.id !== active.id) {
          onMove(String(active.id), String(over.id));
        }
      }}
      sensors={sensors}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul>{children}</ul>
      </SortableContext>
    </DndContext>
  );
}

/** A step's circle and handle, in the margin, and what it holds. */
function StepRow({
  children,
  done,
  id,
  name,
  neighbors,
  onDone,
  onMove,
}: {
  children: ReactNode;
  done: boolean;
  id: string;
  name: string;
  /** The steps before and after it. */
  neighbors: [string | undefined, string | undefined];
  onDone: (done: boolean) => void;
  /** Put it in the place of one of them. */
  onMove: (to: string) => void;
}) {
  const {
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id });

  function handleHandleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const to = { ArrowDown: neighbors[1], ArrowUp: neighbors[0] }[event.key];
    if (!event.key.startsWith("Arrow")) {
      return;
    }
    event.preventDefault();
    if (to) {
      // Moving its row can take the handle out of the document and back,
      // which drops its focus.
      const handle = event.currentTarget;
      flushSync(() => onMove(to));
      handle.focus();
    }
  }

  return (
    <li
      className={cn(
        "group/step hover:bg-muted/60 focus-within:bg-muted/60 relative -mr-2 -ml-10 flex items-start rounded-md pr-2 pl-10",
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
      <button
        {...listeners}
        aria-keyshortcuts="ArrowUp ArrowDown"
        aria-label={`Reorder ${name}`}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-0 left-0 z-10 flex h-7 w-3 cursor-grab touch-none items-center justify-center rounded-sm opacity-0 outline-none group-focus-within/step:opacity-100 group-hover/step:opacity-100 focus-visible:ring-2 active:cursor-grabbing pointer-coarse:opacity-100"
        onKeyDown={handleHandleKey}
        ref={setActivatorNodeRef}
        title="Drag, or press ↑ or ↓, to reorder"
        type="button"
      >
        <GripVertical className="size-3 shrink-0" />
      </button>
      <Checkbox
        aria-label={`Done: ${name}`}
        checked={done}
        className="absolute top-1.5 left-3 rounded-full after:-inset-x-1.5 after:-inset-y-1.5"
        onCheckedChange={(checked) => onDone(checked === true)}
      />
      {children}
    </li>
  );
}
