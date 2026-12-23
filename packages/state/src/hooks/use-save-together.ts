"use client";

import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { useQueryClient } from "@tanstack/react-query";
import { uuidv7 } from "uuidv7";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { saveAll } from "../save-all";
import { useTaskMutations } from "./use-tasks";

/** What is done to several tasks at once, as one step for Undo. */
export function useSaveTogether() {
  const queryClient = useQueryClient();
  const { notifyError } = useStateConfig();
  const { deleteTask, updateTask } = useTaskMutations();

  return {
    deleteTogether: (tasks: Task[]) => {
      const together = uuidv7();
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
          offersUndo: together,
          scope: "this",
        })
      );
    },
    updateTogether: (
      verb: string,
      tasks: Task[],
      changesOf: (task: Task) => TaskChanges
    ) => {
      const together = uuidv7();
      // Subtasks last: each has to fit inside its task's new dates.
      const inOrder = [...tasks].sort(
        (a, b) =>
          Number(a.parentTaskId !== null) - Number(b.parentTaskId !== null)
      );
      saveAll(notifyError, verb, inOrder, (task) => {
        // By a second try it can have changed: `tagIds` replaces all its tags.
        const listed = queryClient
          .getQueryData<Task[]>(TASKS_QUERY_KEY)
          ?.find(({ id }) => id === task.id);
        return updateTask.mutateAsync({
          failureMessage: null,
          id: task.id,
          // One question for each task would be too many.
          moveSubtasksInside: true,
          offersUndo: together,
          scope: "this",
          task: changesOf(listed ?? task),
        });
      });
    },
  };
}
