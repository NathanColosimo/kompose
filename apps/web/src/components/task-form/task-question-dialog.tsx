"use client";

import type { TaskQuestion } from "@kompose/state/hooks/use-tasks";
import { taskQuestionAtom, useTasks } from "@kompose/state/hooks/use-tasks";
import {
  finishSubtasksQuestion,
  moveSubtasksQuestion,
} from "@kompose/state/subtasks";
import { useAtom } from "jotai";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/**
 * What an update to a parent task waits on (`taskQuestionAtom`), mounted
 * once with the dashboard: the editor or row that asked may be gone by the
 * time it's answered.
 */
export function TaskQuestionDialog() {
  const [question, setQuestion] = useAtom(taskQuestionAtom);
  const { updateTask } = useTasks();
  // The words stay while the dialog fades out.
  const [shown, setShown] = useState<TaskQuestion | null>(question);
  if (question && question !== shown) {
    setShown(question);
  }

  const close = () => setQuestion(null);
  const send = (flags: {
    completeOpenSubtasks?: boolean;
    moveSubtasksInside?: boolean;
  }) => {
    if (!question) {
      return;
    }
    updateTask.mutate({ ...question.update, ...flags });
    close();
  };

  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
      open={question !== null}
    >
      {shown ? <TaskQuestionContent onSend={send} question={shown} /> : null}
    </AlertDialog>
  );
}

/** The question's words and answers, for an `AlertDialog` that shows it. */
export function TaskQuestionContent({
  onSend,
  question,
}: {
  onSend: (flags: {
    completeOpenSubtasks?: boolean;
    moveSubtasksInside?: boolean;
  }) => void;
  question: TaskQuestion;
}) {
  // Nothing opens it by a trigger, so Radix would leave focus nowhere.
  // It goes back to what had it, such as Mark done, when that's still there.
  const returnFocusTo = useRef<Element | null>(null);
  const focus = {
    onCloseAutoFocus: (event: Event) => {
      const element = returnFocusTo.current;
      if (element instanceof HTMLElement && element.isConnected) {
        event.preventDefault();
        element.focus();
      }
    },
    onOpenAutoFocus: () => {
      returnFocusTo.current = document.activeElement;
    },
  };
  switch (question.kind) {
    case "completeOpenSubtasks": {
      const { message, title } = finishSubtasksQuestion(question.openCount);
      return (
        <AlertDialogContent {...focus}>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              onClick={() => onSend({ completeOpenSubtasks: false })}
              variant="outline"
            >
              No, just this task
            </Button>
            {/* Not an AlertDialogAction, which would close the dialog after
                `onSend`, dropping the editor's next question. */}
            <Button onClick={() => onSend({ completeOpenSubtasks: true })}>
              Finish all
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      );
    }
    case "moveSubtasksInside": {
      const { message, move, title } = moveSubtasksQuestion(question.subtasks);
      return (
        <AlertDialogContent {...focus}>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep old dates</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => onSend({ moveSubtasksInside: true })}
            >
              {move}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      );
    }
    default:
      return question satisfies never;
  }
}
