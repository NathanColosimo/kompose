import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import React from "react";
import type { Temporal } from "temporal-polyfill";
import { useAskWorkedBeforeDone } from "@/components/tasks/use-ask-worked";
import { UndoNotice, useUndoNotice } from "@/components/ui/undo-notice";

// Long enough to see the check in its place: with the write and the next
// frame, it is on screen for about 200 ms before the row leaves.
const COMPLETE_BEAT_MS = 100;

export function useTaskTicks() {
  const { updateTask } = useTasks();
  // A mutation is a new object on every render; its functions are not, and
  // the rows of a list are drawn again when what they call changes.
  const { mutate: update, mutateAsync: updateAndWait } = updateTask;
  const askWorked = useAskWorkedBeforeDone();

  // Tasks marked done whose write hasn't settled.
  const [completing, setCompleting] = React.useState<ReadonlySet<string>>(
    new Set()
  );
  // The beats still running, by task ID. One that has started ends in its
  // write, whichever list or screen is shown by then.
  const beats = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The tasks the Undo notice is about, each with the `updatedAt` it had
  // before it was completed.
  const { hide, notice, show } = useUndoNotice<{
    message: string;
    tasks: Pick<TaskSelectDecoded, "id" | "updatedAt">[];
  }>();

  function setIsCompleting(id: string, isCompleting: boolean) {
    setCompleting((current) => {
      const next = new Set(current);
      if (isCompleting) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  /** Returns what hides this notice, unless a later one has replaced it. */
  function offerUndo(tasks: TaskSelectDecoded[]) {
    const shown = {
      message:
        tasks.length === 1
          ? `Completed “${tasks[0]?.title}”`
          : `Completed ${tasks.length} tasks`,
      tasks: tasks.map(({ id, updatedAt }) => ({ id, updatedAt })),
    };
    show(shown);
    return () => hide(shown);
  }

  /** `confirm` counts a task's last block as worked, once it is done. */
  function writeDone(
    tasks: TaskSelectDecoded[],
    hideNotice: () => void,
    confirm: ((taskId: string) => void) | null
  ) {
    for (const task of tasks) {
      beats.current.delete(task.id);
      updateAndWait({ id: task.id, scope: "this", task: { status: "done" } })
        .then(() => confirm?.(task.id))
        // `notifyError` has shown the failure, and the task is to-do again.
        .catch(hideNotice)
        .finally(() => setIsCompleting(task.id, false));
    }
  }

  /** Stops a completion still in its beat. False when `id` has none. */
  function cancelBeat(id: string) {
    const beat = beats.current.get(id);
    if (!beat) {
      return false;
    }
    clearTimeout(beat);
    beats.current.delete(id);
    setIsCompleting(id, false);
    return true;
  }

  /**
   * Undo passes the `updatedAt` the task had before it was completed, so the
   * Inbox, which lists the newest update first, shows it where it was. It
   * only reopens the task: a block counted as worked was the user's own
   * answer, and stays counted.
   */
  function markTodo(id: string, updatedAt?: Temporal.Instant) {
    setIsCompleting(id, false);
    update({ id, scope: "this", task: { status: "todo", updatedAt } });
  }

  /** `onCancel`: the user cancelled the question it may ask first. */
  function toggleDone(task: TaskSelectDecoded, onCancel?: () => void) {
    if (cancelBeat(task.id)) {
      // Tapped again within the beat: it was never written.
      hide();
    } else if (task.status === "done") {
      markTodo(task.id);
    } else {
      askWorked(
        [task],
        (confirm) => {
          // Undo shows with the check; the row leaves after the beat.
          const hideNotice = offerUndo([task]);
          setIsCompleting(task.id, true);
          beats.current.set(
            task.id,
            setTimeout(
              () => writeDone([task], hideNotice, confirm),
              COMPLETE_BEAT_MS
            )
          );
        },
        onCancel
      );
    }
  }

  return {
    /** `onAnswered`: they will be completed, past the question it may ask. */
    completeAll: (tasks: TaskSelectDecoded[], onAnswered: () => void) =>
      askWorked(tasks, (confirm) => {
        onAnswered();
        writeDone(tasks, offerUndo(tasks), confirm);
      }),
    completing,
    isNoticeShown: notice !== null,
    toggleDone,
    undoNotice: notice ? (
      <UndoNotice
        notice={notice}
        onDismiss={hide}
        onUndo={() => {
          hide();
          for (const task of notice.tasks) {
            if (!cancelBeat(task.id)) {
              markTodo(task.id, task.updatedAt);
            }
          }
        }}
      />
    ) : null,
  };
}
