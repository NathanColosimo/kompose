"use client";

import type { DeleteScope } from "@kompose/api/routers/task/contract";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { SCOPE_DIALOG_COPY } from "@kompose/state/recurrence-scope-options";
import { useAtomValue, useSetAtom } from "jotai";
import type { ComponentProps } from "react";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { dropRowsAtom } from "@/hooks/use-toggle-done";

/**
 * "Delete task?", in an `AlertDialog`: for a repeating task, this occurrence
 * or this and following. A task's subtasks are deleted with it.
 */
export function TaskDeleteQuestion({
  isRecurring,
  onCloseAutoFocus,
  onDelete,
  taskId,
}: {
  isRecurring: boolean;
  taskId: string;
  onCloseAutoFocus: ComponentProps<
    typeof AlertDialogContent
  >["onCloseAutoFocus"];
  onDelete: (scope: DeleteScope) => void;
}) {
  const hasSubtasks = useAtomValue(subtaskFactsAtomFamily(taskId))?.total;
  const dropRows = useSetAtom(dropRowsAtom);
  const confirm = (scope: DeleteScope) => {
    dropRows(taskId);
    onDelete(scope);
  };
  return (
    <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete task?</AlertDialogTitle>
        <AlertDialogDescription>
          {hasSubtasks ? "Its subtasks are deleted with it. " : null}
          {isRecurring
            ? SCOPE_DIALOG_COPY.deleteTask.description
            : SCOPE_DIALOG_COPY.deleteTaskAlone.description}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter
        className={isRecurring ? "flex-col gap-2 sm:flex-col" : ""}
      >
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        {isRecurring ? (
          <>
            <AlertDialogAction onClick={() => confirm("this")}>
              Only this occurrence
            </AlertDialogAction>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => confirm("following")}
            >
              This and following
            </AlertDialogAction>
          </>
        ) : (
          <AlertDialogAction onClick={() => confirm("this")}>
            Delete
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
