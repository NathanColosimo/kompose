"use client";

import {
  taskQuestionAtom,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import { useAtom } from "jotai";
import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useGiveFocusBack } from "@/hooks/use-give-focus-back";

/**
 * Asks what an update to a task with subtasks waits on (`taskQuestionAtom`)
 * and sends it with the answer. Mounted once with the dashboard, since the
 * editor or row that asked may be gone by then.
 */
export function TaskQuestionDialog() {
  const [question, setQuestion] = useAtom(taskQuestionAtom);
  const { updateTaskOrAsk } = useTaskMutations();
  const { giveBack, remember } = useGiveFocusBack();
  const cancelRef = useRef<HTMLButtonElement>(null);
  if (!question) {
    return null;
  }
  const isFinish = question.flag === "completeOpenSubtasks";
  // Through the same check, so finishing can go on to ask about the dates.
  const answer = (value: boolean) => {
    setQuestion(null);
    updateTaskOrAsk({ ...question.update, [question.flag]: value });
    // The next question can follow in the same dialog, where the focus would
    // be on the button that agrees to it.
    cancelRef.current?.focus();
  };
  const cancel = () => {
    setQuestion(null);
    if (question.rest) {
      updateTaskOrAsk(question.rest);
    }
  };

  return (
    <AlertDialog onOpenChange={cancel} open>
      <AlertDialogContent
        onBlur={remember}
        onCloseAutoFocus={giveBack}
        onFocus={remember}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{question.title}</AlertDialogTitle>
          <AlertDialogDescription>{question.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>
            {isFinish ? "Cancel" : "Keep old dates"}
          </AlertDialogCancel>
          {isFinish ? (
            <Button onClick={() => answer(false)} variant="outline">
              No, just this task
            </Button>
          ) : null}
          <Button onClick={() => answer(true)}>
            {isFinish ? "Finish all" : "Move subtasks"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
