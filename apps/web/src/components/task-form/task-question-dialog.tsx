"use client";

import type { TaskQuestion } from "@kompose/state/hooks/use-tasks";
import { taskQuestionAtom, useTasks } from "@kompose/state/hooks/use-tasks";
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

function subtasksWord(count: number) {
  return count === 1 ? "subtask" : "subtasks";
}

/** "Outline, Call teacher and 1 more" */
function namedSubtasks(subtasks: { title: string }[]) {
  const titles = subtasks.map((subtask) => subtask.title || "(No title)");
  if (titles.length <= 3) {
    return new Intl.ListFormat(undefined, { type: "conjunction" }).format(
      titles
    );
  }
  return `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`;
}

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
      const count = question.openCount;
      return (
        <AlertDialogContent {...focus}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Also finish {count} open {subtasksWord(count)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Otherwise only this task is marked done, and its{" "}
              {subtasksWord(count)} stay open.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              onClick={() => onSend({ completeOpenSubtasks: false })}
              variant="outline"
            >
              No, just this task
            </Button>
            <AlertDialogAction
              onClick={() => onSend({ completeOpenSubtasks: true })}
            >
              Finish all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      );
    }
    case "moveSubtasksInside": {
      const count = question.subtasks.length;
      return (
        <AlertDialogContent {...focus}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Move {count} {subtasksWord(count)} inside?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The new dates leave {namedSubtasks(question.subtasks)} outside
              them. Moving keeps each one's time and length where it can.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep old dates</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => onSend({ moveSubtasksInside: true })}
            >
              Move {subtasksWord(count)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      );
    }
    default:
      return question satisfies never;
  }
}
