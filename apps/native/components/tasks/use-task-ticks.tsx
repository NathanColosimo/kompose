import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import type { Temporal } from "temporal-polyfill";
import type { Completion } from "@/components/tasks/subtasks";
import { completedMessage, openSubtasksOf } from "@/components/tasks/subtasks";
import { UndoNotice, useUndoNotice } from "@/components/ui/undo-notice";
import { askFinishSubtasks } from "@/lib/scope-alert";

// Long enough to see the check in its place: with the write and the next
// frame, it is on screen for about 200 ms before the row leaves.
const COMPLETE_BEAT_MS = 100;

type Undone = Pick<TaskSelectDecoded, "id" | "updatedAt">;

export function useTaskTicks() {
  const queryClient = useQueryClient();
  const { updateTask } = useTasks();
  // A mutation is a new object on every render; its functions are not, and
  // the rows of a list are drawn again when what they call changes.
  const { mutate: update, mutateAsync: updateAndWait } = updateTask;

  // Tasks marked done whose write hasn't settled.
  const [completing, setCompleting] = React.useState<ReadonlySet<string>>(
    new Set()
  );
  // The beats still running, by task ID. One that has started ends in its
  // write, whichever list or screen is shown by then.
  const beats = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The tasks the Undo notice is about, each with the `updatedAt` it had
  // before it was completed, and the subtasks its write finished.
  const { hide, notice, show } = useUndoNotice<{
    message: string;
    tasks: (Undone & { subtasks: Undone[] })[];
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
  function offerUndo(completions: Completion[]) {
    const undone = ({ id, updatedAt }: Undone) => ({ id, updatedAt });
    const shown = {
      message: completedMessage(completions),
      tasks: completions.map(({ subtasks, task }) => ({
        ...undone(task),
        subtasks: subtasks.map(undone),
      })),
    };
    show(shown);
    return () => hide(shown);
  }

  function writeDone(completions: Completion[], hideNotice: () => void) {
    for (const { subtasks, task } of completions) {
      beats.current.delete(task.id);
      updateAndWait({
        completeOpenSubtasks: subtasks.length > 0,
        id: task.id,
        scope: "this",
        task: { status: "done" },
      })
        // `notifyError` has shown the failure, and the task is to-do again.
        .catch(hideNotice)
        .finally(() => setIsCompleting(task.id, false));
    }
  }

  /**
   * `finish` gets `tasks` once it's known what to do with their open
   * subtasks: when they have any, the user is asked whether to finish them
   * too, and Cancel finishes nothing.
   */
  function whenAnswered(
    tasks: TaskSelectDecoded[],
    finish: (completions: Completion[]) => void
  ) {
    const open = openSubtasksOf(
      queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY) ?? [],
      tasks
    );
    // Each with its open subtasks when `all` of them are finished too.
    const completions = (all: boolean) =>
      tasks.map((task) => ({
        subtasks: all ? (open.get(task.id) ?? []) : [],
        task,
      }));
    if (open.size === 0) {
      finish(completions(false));
      return;
    }
    const openCount = [...open.values()].reduce(
      (count, subtasks) => count + subtasks.length,
      0
    );
    askFinishSubtasks({ openCount, taskCount: tasks.length }, (all) =>
      finish(completions(all))
    );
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
   * Inbox, which lists the newest update first, shows it where it was.
   */
  function markTodo(id: string, updatedAt?: Temporal.Instant) {
    setIsCompleting(id, false);
    update({ id, scope: "this", task: { status: "todo", updatedAt } });
  }

  function toggleDone(task: TaskSelectDecoded) {
    if (cancelBeat(task.id)) {
      // Tapped again within the beat: it was never written.
      hide();
    } else if (task.status === "done") {
      markTodo(task.id);
    } else {
      // Undo shows with the check; the row leaves after the beat.
      whenAnswered([task], (completions) => {
        const hideNotice = offerUndo(completions);
        setIsCompleting(task.id, true);
        beats.current.set(
          task.id,
          setTimeout(() => writeDone(completions, hideNotice), COMPLETE_BEAT_MS)
        );
      });
    }
  }

  return {
    /** `onStart` runs once they're being finished, not on Cancel. */
    completeAll: (tasks: TaskSelectDecoded[], onStart: () => void) =>
      whenAnswered(tasks, (completions) => {
        onStart();
        writeDone(completions, offerUndo(completions));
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
            if (cancelBeat(task.id)) {
              // Never written, so neither were its subtasks.
              continue;
            }
            markTodo(task.id, task.updatedAt);
            for (const subtask of task.subtasks) {
              markTodo(subtask.id, subtask.updatedAt);
            }
          }
        }}
      />
    ) : null,
  };
}
