"use client";

import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { useTaskBlocks, useTasks } from "@kompose/state/hooks/use-tasks";
import { blockToConfirmOnDone } from "@kompose/state/task-blocks";
import { formatDuration, formatEventWhen } from "@kompose/state/temporal-utils";
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback } from "react";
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

/** A task being marked done, waiting on whether its last block was worked. */
interface PendingDone {
  block: TaskBlockDecoded;
  /** Marks it done. */
  finish: () => void;
}

/**
 * The question's subject stays after it closes, so its words don't change
 * as it fades.
 */
const workedQuestionAtom = atom<{ open: boolean; pending: PendingDone | null }>(
  { open: false, pending: null }
);

/**
 * Runs `finish` (marking `task` done), first asking "Count the last block
 * as worked?" when a block has ended unconfirmed. Worked time is never
 * assumed, so a split task isn't completed past one without asking.
 */
export function useAskWorkedBeforeDone() {
  const store = useStore();
  const setQuestion = useSetAtom(workedQuestionAtom);
  return useCallback(
    (task: TaskSelectDecoded, finish: () => void) => {
      const block =
        task.status === "done"
          ? undefined
          : blockToConfirmOnDone(task, {
              now: store.get(nowZonedDateTimeAtom),
              timeZone: store.get(timezoneAtom),
            });
      if (!block) {
        finish();
        return;
      }
      setQuestion({ open: true, pending: { block, finish } });
    },
    [setQuestion, store]
  );
}

/** Done or not done, from a task's checkbox or menu. */
export function useToggleTaskDone() {
  const { updateTask } = useTasks();
  const askWorked = useAskWorkedBeforeDone();
  return useCallback(
    (task: TaskSelectDecoded) => {
      const status = task.status === "done" ? "todo" : "done";
      askWorked(task, () =>
        updateTask.mutate({ id: task.id, scope: "this", task: { status } })
      );
    },
    [askWorked, updateTask]
  );
}

/** The one question every way of completing a task asks; mounted once. */
export function WorkedQuestion() {
  const [{ open, pending }, setQuestion] = useAtom(workedQuestionAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { updateBlock } = useTaskBlocks();
  const block = pending?.block;
  const start = block?.startDate.toZonedDateTime({
    plainTime: block.startTime,
    timeZone,
  });

  return (
    <AlertDialog
      onOpenChange={(nextOpen) =>
        setQuestion((question) => ({ ...question, open: nextOpen }))
      }
      open={open}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Count the last block
            {block ? ` (${formatDuration(block.durationMinutes)})` : ""} as
            worked?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {block && start
              ? `${formatEventWhen(start, start.add({ minutes: block.durationMinutes }))}. `
              : ""}
            Only time you confirm counts as worked.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-secondary text-secondary-foreground hover:bg-secondary/80"
            onClick={() => pending?.finish()}
          >
            No, just complete
          </AlertDialogAction>
          <AlertDialogAction
            onClick={() => {
              if (!(pending && block)) {
                return;
              }
              // Done first: an editor's save carries the schedule it showed,
              // and confirming this block moves the task on to the next one.
              pending.finish();
              updateBlock.mutate({
                block: { workedMinutes: block.durationMinutes },
                blockId: block.id,
              });
            }}
          >
            Yes, count it
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
