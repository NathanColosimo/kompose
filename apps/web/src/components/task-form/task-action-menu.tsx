"use client";

import { openBlock } from "@kompose/api/routers/task/blocks";
import type {
  TaskSelectDecoded,
  TaskUpdateDecoded,
} from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import {
  Check,
  Inbox,
  SquareArrowOutUpRight,
  Sun,
  Sunrise,
  Trash2,
  Undo2,
} from "lucide-react";
import type { ReactElement, RefObject } from "react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  useContextMenuActions,
} from "@/components/ui/context-menu";
import { TaskDeleteQuestion } from "./task-delete-question";
import { useToggleTaskDone } from "./worked-question";

/**
 * A task row's or calendar block's right-click menu, as the iPad's. A row
 * offers the quick moves, on an unfinished task that doesn't repeat; a
 * block offers Open. Delete asks first, as the editor does.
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
  surface: "calendar" | "sidebar";
  task: TaskSelectDecoded;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const { deleteTask, updateTask } = useTasks();
  const toggleDone = useToggleTaskDone();
  const [isAskingDelete, setIsAskingDelete] = useState(false);
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();

  const isDone = task.status === "done";
  // A split task moves by its open block; once every block is confirmed,
  // Add time plans more.
  const canMove =
    surface === "sidebar" &&
    !(isDone || task.seriesMasterId !== null) &&
    (task.blocks.length === 0 || openBlock(task.blocks) !== undefined);
  const tomorrow = today.add({ days: 1 });
  const update = (fields: TaskUpdateDecoded) =>
    updateTask.mutate({ id: task.id, scope: "this", task: fields });

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent onCloseAutoFocus={onCloseAutoFocus}>
          {surface === "calendar" ? (
            <ContextMenuItem
              onSelect={afterClose(() => editorButtonRef.current?.click())}
            >
              <SquareArrowOutUpRight />
              Open
            </ContextMenuItem>
          ) : null}
          {/* After the menu gives focus back, so a question keeps it. */}
          <ContextMenuItem onSelect={afterClose(() => toggleDone(task))}>
            {isDone ? <Undo2 /> : <Check />}
            {isDone ? "Mark as not done" : "Mark as done"}
          </ContextMenuItem>
          {canMove && !task.startDate?.equals(today) ? (
            <ContextMenuItem onSelect={() => update({ startDate: today })}>
              <Sun />
              Do today
            </ContextMenuItem>
          ) : null}
          {canMove && !task.startDate?.equals(tomorrow) ? (
            <ContextMenuItem onSelect={() => update({ startDate: tomorrow })}>
              <Sunrise />
              Do tomorrow
            </ContextMenuItem>
          ) : null}
          {/* A split task is unscheduled by deleting its blocks. */}
          {canMove && task.startDate !== null && task.blocks.length === 0 ? (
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
      <AlertDialog onOpenChange={setIsAskingDelete} open={isAskingDelete}>
        <TaskDeleteQuestion
          isRecurring={task.seriesMasterId !== null}
          // Back to the task when it's still there (Cancel).
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editorButtonRef.current?.focus();
          }}
          onDelete={(scope) => deleteTask.mutate({ id: task.id, scope })}
        />
      </AlertDialog>
    </>
  );
}
