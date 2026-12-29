"use client";

import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import {
  CalendarDays,
  Check,
  Inbox,
  SquareArrowOutUpRight,
  Sun,
  Sunrise,
  Trash2,
  Undo2,
} from "lucide-react";
import type { ComponentProps, ReactElement, RefObject } from "react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Calendar } from "@/components/ui/calendar";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  useContextMenuActions,
} from "@/components/ui/context-menu";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { TaskDeleteQuestion } from "./task-delete-question";
import { TaskEditPopover } from "./task-edit-popover";

/**
 * Not for a task of today, unless its time is over. A component, so that it
 * looks when the menu opens: the row isn't drawn again when the time passes.
 */
function DoTodayItem({ onSelect, task }: { onSelect: () => void; task: Task }) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  return !task.startDate?.equals(today) ||
    changesForDay(task, today, timeZone).startTime === null ? (
    <ContextMenuItem onSelect={onSelect}>
      <Sun />
      Do today
    </ContextMenuItem>
  ) : null;
}

/**
 * A task row's or calendar block's right-click menu, as the iPad's. A row
 * offers the quick moves, on an unfinished task that doesn't repeat; a
 * block offers Open. Delete asks first, as the editor does.
 *
 * The task's editor is around the menu, not in it: React passes a press in the
 * editor on to what it's inside of, and a finger held in the notes would open
 * the menu. The button that opens it is a `PopoverTrigger` in `children`.
 */
export function TaskActionMenu({
  children,
  editorButtonRef,
  surface,
  task,
}: {
  children: ReactElement;
  /** The button that opens the task's editor, for Open and for focus. */
  editorButtonRef: RefObject<HTMLButtonElement | null>;
  surface: ComponentProps<typeof TaskEditPopover>["surface"];
  task: Task;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { deleteTask, updateTaskOrAsk } = useTaskMutations();
  const [isAskingDelete, setIsAskingDelete] = useState(false);
  const [isPickingDate, setIsPickingDate] = useState(false);
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();

  const isDone = task.status === "done";
  // A repeating task moves from its editor, and one with blocks by them.
  const canMove =
    surface === "sidebar" &&
    !(isDone || task.seriesMasterId !== null || task.blocks.length > 0);
  const tomorrow = today.add({ days: 1 });
  const startDate = task.startDate
    ? temporalToPickerDate(task.startDate)
    : undefined;
  const update = (fields: TaskChanges) =>
    updateTaskOrAsk({ id: task.id, scope: "this", task: fields });

  return (
    <TaskEditPopover surface={surface} task={task} triggerRef={editorButtonRef}>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent onCloseAutoFocus={onCloseAutoFocus}>
          {surface === "sidebar" ? null : (
            <ContextMenuItem
              onSelect={afterClose(() => editorButtonRef.current?.click())}
            >
              <SquareArrowOutUpRight />
              Open
            </ContextMenuItem>
          )}
          <ContextMenuItem
            onSelect={() => update({ status: isDone ? "todo" : "done" })}
          >
            {isDone ? <Undo2 /> : <Check />}
            {isDone ? "Mark as not done" : "Mark as done"}
          </ContextMenuItem>
          {canMove ? (
            <DoTodayItem
              onSelect={() => update(changesForDay(task, today, timeZone))}
              task={task}
            />
          ) : null}
          {canMove && !task.startDate?.equals(tomorrow) ? (
            <ContextMenuItem onSelect={() => update({ startDate: tomorrow })}>
              <Sunrise />
              Do tomorrow
            </ContextMenuItem>
          ) : null}
          {canMove ? (
            <ContextMenuItem
              onSelect={afterClose(() => setIsPickingDate(true))}
            >
              <CalendarDays />
              Pick a date…
            </ContextMenuItem>
          ) : null}
          {canMove && task.startDate !== null ? (
            <ContextMenuItem
              onSelect={() => update({ startDate: null, startTime: null })}
            >
              <Inbox />
              Move to Inbox
            </ContextMenuItem>
          ) : null}
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={afterClose(() => setIsAskingDelete(true))}
            variant="destructive"
          >
            <Trash2 />
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Popover onOpenChange={setIsPickingDate} open={isPickingDate}>
        <PopoverAnchor virtualRef={editorButtonRef} />
        <PopoverContent
          align="start"
          aria-label="Pick a date"
          className="w-auto p-0"
          // Back to the task, unless a press outside put the focus elsewhere.
          onCloseAutoFocus={() => {
            if (document.activeElement === document.body) {
              editorButtonRef.current?.focus({ preventScroll: true });
            }
          }}
        >
          <Calendar
            autoFocus
            defaultMonth={startDate}
            mode="single"
            onSelect={(date) => {
              setIsPickingDate(false);
              const day = pickerDateToTemporal(date);
              // Any save moves a task up in its tag's list.
              if (!task.startDate?.equals(day)) {
                update(changesForDay(task, day, timeZone));
              }
            }}
            required
            selected={startDate}
          />
        </PopoverContent>
      </Popover>
      <AlertDialog onOpenChange={setIsAskingDelete} open={isAskingDelete}>
        <TaskDeleteQuestion
          isRecurring={task.seriesMasterId !== null}
          // Back to the task when it's still there (Cancel).
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editorButtonRef.current?.focus({ preventScroll: true });
          }}
          onDelete={(scope) => deleteTask.mutate({ id: task.id, scope })}
          taskId={task.id}
        />
      </AlertDialog>
    </TaskEditPopover>
  );
}
