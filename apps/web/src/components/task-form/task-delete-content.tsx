import type { DeleteScope } from "@kompose/api/routers/task/contract";
import { SCOPE_DIALOG_COPY } from "@kompose/state/recurrence-scope-options";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export function TaskDeleteContent({
  isRecurring,
  confirmDelete,
  onCloseAutoFocus,
}: {
  isRecurring: boolean;
  confirmDelete: (scope: DeleteScope) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <AlertDialogContent
      onCloseAutoFocus={onCloseAutoFocus}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>Delete task?</AlertDialogTitle>
        <AlertDialogDescription>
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
            <AlertDialogAction onClick={() => confirmDelete("this")}>
              Only this occurrence
            </AlertDialogAction>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => confirmDelete("following")}
            >
              This and following
            </AlertDialogAction>
          </>
        ) : (
          <AlertDialogAction onClick={() => confirmDelete("this")}>
            Delete
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
