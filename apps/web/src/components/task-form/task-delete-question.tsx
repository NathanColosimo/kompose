"use client";

import type { DeleteScope } from "@kompose/api/routers/task/contract";
import { SCOPE_DIALOG_COPY } from "@kompose/state/recurrence-scope-options";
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

/**
 * "Delete task?", in an `AlertDialog`: for a repeating task, this occurrence
 * or this and following. A task's subtasks are deleted with it.
 */
export function TaskDeleteQuestion({
  isRecurring,
  onCloseAutoFocus,
  onDelete,
  subtaskCount,
}: {
  isRecurring: boolean;
  subtaskCount: number;
  onCloseAutoFocus: ComponentProps<
    typeof AlertDialogContent
  >["onCloseAutoFocus"];
  onDelete: (scope: DeleteScope) => void;
}) {
  let subtasksGoing = "";
  if (subtaskCount === 1) {
    subtasksGoing = "Its subtask goes with it. ";
  } else if (subtaskCount > 1) {
    subtasksGoing = `Its ${subtaskCount} subtasks go with it. `;
  }
  return (
    <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete task?</AlertDialogTitle>
        <AlertDialogDescription>
          {isRecurring
            ? SCOPE_DIALOG_COPY.deleteTask.description
            : `${subtasksGoing}${SCOPE_DIALOG_COPY.deleteTaskAlone.description}`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter
        className={isRecurring ? "flex-col gap-2 sm:flex-col" : ""}
      >
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        {isRecurring ? (
          <>
            <AlertDialogAction onClick={() => onDelete("this")}>
              Only this occurrence
            </AlertDialogAction>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => onDelete("following")}
            >
              This and following
            </AlertDialogAction>
          </>
        ) : (
          <AlertDialogAction onClick={() => onDelete("this")}>
            Delete
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
