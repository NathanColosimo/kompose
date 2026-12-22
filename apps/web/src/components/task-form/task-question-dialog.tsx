"use client";

import {
  taskQuestionAtom,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import { useAtom, useSetAtom } from "jotai";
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
import { keepRowsAtom } from "@/hooks/use-toggle-done";

/**
 * Asks what an update to a task with subtasks waits on (`taskQuestionAtom`)
 * and sends it with the answer. Mounted once with the dashboard, since the
 * editor or row that asked may be gone by then.
 */
export function TaskQuestionDialog() {
  const [question, setQuestion] = useAtom(taskQuestionAtom);
  const { updateTaskOrAsk } = useTaskMutations();
  const keepRows = useSetAtom(keepRowsAtom);
  if (!question) {
    return null;
  }
  const isFinish = question.flag === "completeOpenSubtasks";
  // Through the same check, so finishing can go on to ask about the dates.
  const answer = (value: boolean) => {
    setQuestion(null);
    if (question.update.task.status) {
      keepRows(question.update.id);
    }
    updateTaskOrAsk({ ...question.update, [question.flag]: value });
  };

  return (
    <AlertDialog onOpenChange={() => setQuestion(null)} open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{question.title}</AlertDialogTitle>
          <AlertDialogDescription>{question.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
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
