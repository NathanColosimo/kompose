import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { useStateConfig } from "@kompose/state/config";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { saveAll } from "@kompose/state/save-all";
import { useSetAtom } from "jotai";
import { uuidv7 } from "uuidv7";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";

/** What the selection's buttons do, each as one step for Undo. */
export function useSelectedTaskSaves() {
  const { notifyError } = useStateConfig();
  const { deleteTask, updateTask } = useTaskMutations();
  const setSelected = useSetAtom(selectedTaskIdsAtom);

  return {
    removeSelected: (tasks: Task[]) => {
      setSelected(null);
      const offersUndo = uuidv7();
      const ids = new Set(tasks.map(({ id }) => id));
      // A subtask goes with its parent, whose Undo brings it back. Its own
      // delete could fail after that and take it out of the Undo.
      const sent = tasks.filter(
        ({ parentTaskId }) => !(parentTaskId && ids.has(parentTaskId))
      );
      saveAll(notifyError, "delete", sent, ({ id }) =>
        deleteTask.mutateAsync({
          failureMessage: null,
          id,
          offersUndo,
          scope: "this",
        })
      );
    },
    updateSelected: (
      verb: string,
      tasks: Task[],
      changesOf: (task: Task) => TaskChanges
    ) => {
      setSelected(null);
      const offersUndo = uuidv7();
      saveAll(notifyError, verb, tasks, (task) =>
        updateTask.mutateAsync({
          failureMessage: null,
          id: task.id,
          offersUndo,
          scope: "this",
          task: changesOf(task),
        })
      );
    },
  };
}
