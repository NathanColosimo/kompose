"use client";

import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { useAtomValue, useSetAtom } from "jotai";
import {
  Check,
  Inbox,
  ListChecks,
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
import { useToggleDone } from "@/hooks/use-toggle-done";
import { toggleTaskSelectedAtom } from "@/state/task-selection";
import { SelectedTaskMenu } from "../sidebar/selected-task-actions";
import { TagSubmenu } from "../tags/tag-submenu";
import { TaskDeleteQuestion } from "./task-delete-question";

/**
 * A task row's or calendar block's right-click menu, as the iPad's. A row
 * offers the quick moves, on an unfinished task that doesn't repeat; a
 * block offers Open. Delete asks first, as the editor does. A selected row's
 * is for all that are selected.
 */
export function TaskActionMenu({
  children,
  editorButtonRef,
  isSelected,
  surface,
  task,
}: {
  children: ReactElement;
  /** The button that opens the task's editor, for Open and for focus. */
  editorButtonRef: RefObject<HTMLButtonElement | null>;
  /** Whether its row is one of those selected in the list. */
  isSelected?: boolean;
  surface: "calendar" | "sidebar";
  task: Task;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const { deleteTask, updateTaskOrAsk } = useTaskMutations();
  const toggleDone = useToggleDone();
  const toggleSelected = useSetAtom(toggleTaskSelectedAtom);
  const [isAskingDelete, setIsAskingDelete] = useState(false);
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();

  const isDone = task.status === "done";
  const canMove =
    surface === "sidebar" && !(isDone || task.seriesMasterId !== null);
  const tomorrow = today.add({ days: 1 });
  const tagIds = task.tags.map(({ id }) => id);
  const update = (fields: TaskChanges) =>
    updateTaskOrAsk({
      id: task.id,
      offersUndo: true,
      scope: "this",
      task: fields,
    });

  if (isSelected) {
    // `ContextMenu` around the row here too, so React keeps the row.
    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <SelectedTaskMenu taskId={task.id} />
      </ContextMenu>
    );
  }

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
          <ContextMenuItem onSelect={() => toggleDone(task)}>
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
          {canMove && task.startDate !== null ? (
            <ContextMenuItem
              onSelect={() => update({ startDate: null, startTime: null })}
            >
              <Inbox />
              Move to Inbox
            </ContextMenuItem>
          ) : null}
          <TagSubmenu
            isOn={(tagId) => tagIds.includes(tagId)}
            onToggle={(tagId) =>
              update({
                tagIds: tagIds.includes(tagId)
                  ? tagIds.filter((id) => id !== tagId)
                  : [...tagIds, tagId],
              })
            }
          />
          <ContextMenuSeparator />
          {surface === "sidebar" ? (
            <ContextMenuItem onSelect={() => toggleSelected(task.id)}>
              <ListChecks />
              Select
            </ContextMenuItem>
          ) : null}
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
          onDelete={(scope) =>
            deleteTask.mutate({ id: task.id, offersUndo: true, scope })
          }
          taskId={task.id}
        />
      </AlertDialog>
    </>
  );
}
