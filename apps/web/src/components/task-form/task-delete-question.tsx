"use client";

import type { DeleteScope } from "@kompose/api/routers/task/contract";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { SCOPE_DIALOG_COPY } from "@kompose/state/recurrence-scope-options";
import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  startOnAction,
} from "@/components/ui/alert-dialog";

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
  return (
    <AlertDialogContent
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenAutoFocus={startOnAction}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>Delete task?</AlertDialogTitle>
        <AlertDialogDescription>
          {hasSubtasks ? "Its subtasks are deleted with it. " : null}
          {isRecurring
            ? "This task repeats."
            : SCOPE_DIALOG_COPY.deleteTaskAlone.description}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter
        className={isRecurring ? "flex-col gap-2 sm:flex-col" : ""}
      >
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        {isRecurring ? (
          <>
            <AlertDialogAction
              onClick={() => onDelete("this")}
              variant="destructive"
            >
              Only this occurrence
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => onDelete("following")}
              variant="destructive"
            >
              This and following
            </AlertDialogAction>
          </>
        ) : (
          <AlertDialogAction
            onClick={() => onDelete("this")}
            variant="destructive"
          >
            Delete
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
