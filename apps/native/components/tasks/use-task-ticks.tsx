import type { Task } from "@kompose/api/routers/task/contract";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import React from "react";
import { uuidv7 } from "uuidv7";

// Long enough to see the check in its place: with the write and the next
// frame, it is on screen for about 200 ms before the row leaves.
const COMPLETE_BEAT_MS = 100;

export function useTaskTicks() {
  const tasksQuery = useTasksQuery();
  const { updateTask, updateTaskOrAsk } = useTaskMutations();
  // A mutation is a new object on every render; its functions are not, and
  // the rows of a list are drawn again when what they call changes.
  const { mutateAsync: updateAndWait } = updateTask;

  // Tasks marked done whose write hasn't settled, each as it was then: one
  // that Undo has put back is another object, and to-do at once.
  const [completing, setCompleting] = React.useState<ReadonlyMap<string, Task>>(
    new Map()
  );
  // The beats still running, by task ID. One that has started ends in its
  // write, whichever list or screen is shown by then.
  const beats = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());

  function stopCompleting(task: Task) {
    setCompleting(
      (current) => new Map([...current].filter(([, each]) => each !== task))
    );
  }

  function writeDone(tasks: Task[]) {
    const offersUndo = uuidv7();
    for (const task of tasks) {
      beats.current.delete(task.id);
      updateAndWait({
        id: task.id,
        offersUndo,
        scope: "this",
        task: { status: "done" },
      })
        // `notifyError` has shown the failure, and the task is to-do again.
        .catch(() => undefined)
        .finally(() => stopCompleting(task));
    }
  }

  function toggleDone(task: Task) {
    const beat = beats.current.get(task.id);
    if (beat) {
      // Tapped again within the beat: it was never written.
      clearTimeout(beat);
      beats.current.delete(task.id);
      setCompleting(
        (current) => new Map([...current].filter(([id]) => id !== task.id))
      );
    } else if (
      task.status === "done" ||
      tasksQuery.data?.some(
        (other) => other.parentTaskId === task.id && other.status !== "done"
      )
    ) {
      // With open subtasks it asks whether to finish them too
      // (`TaskQuestionAlerts`), so there's no beat.
      updateTaskOrAsk({
        id: task.id,
        offersUndo: true,
        scope: "this",
        task: { status: task.status === "done" ? "todo" : "done" },
      });
    } else {
      setCompleting((current) => new Map(current).set(task.id, task));
      beats.current.set(
        task.id,
        setTimeout(() => writeDone([task]), COMPLETE_BEAT_MS)
      );
    }
  }

  return { completeAll: writeDone, completing, toggleDone };
}
