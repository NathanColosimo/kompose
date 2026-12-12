"use client";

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
import type { KeyboardEvent, ReactElement, RefObject } from "react";
import { useRef, useState } from "react";
import { AlertDialog } from "@/components/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { TaskDeleteQuestion } from "./task-delete-question";

/**
 * The Menu key and Shift+F10 open the menu at the focused control. Not
 * every browser sends them as a `contextmenu` event, and one that does may
 * place it anywhere.
 */
function openFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  const isMenuKey =
    event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
  // A key in the editor reaches here through React's tree, from its portal.
  if (
    !(
      isMenuKey &&
      event.target instanceof Element &&
      event.currentTarget.contains(event.target)
    )
  ) {
    return;
  }
  event.preventDefault();
  const { bottom, left } = event.target.getBoundingClientRect();
  event.target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: left,
      clientY: bottom,
    })
  );
}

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
  const [isAskingDelete, setIsAskingDelete] = useState(false);
  // Run once the menu has closed and given focus back, so the editor or
  // the question it opens keeps focus.
  const afterClose = useRef<(() => void) | null>(null);

  const isDone = task.status === "done";
  const canMove =
    surface === "sidebar" && !(isDone || task.seriesMasterId !== null);
  const tomorrow = today.add({ days: 1 });
  const update = (fields: TaskUpdateDecoded) =>
    updateTask.mutate({ id: task.id, scope: "this", task: fields });

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild onKeyDown={openFromKeyboard}>
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent
          onCloseAutoFocus={(event) => {
            const run = afterClose.current;
            if (!run) {
              return;
            }
            event.preventDefault();
            afterClose.current = null;
            run();
          }}
        >
          {surface === "calendar" ? (
            <ContextMenuItem
              onSelect={() => {
                afterClose.current = () => editorButtonRef.current?.click();
              }}
            >
              <SquareArrowOutUpRight />
              Open
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            onSelect={() => update({ status: isDone ? "todo" : "done" })}
          >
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
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => {
              afterClose.current = () => setIsAskingDelete(true);
            }}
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
