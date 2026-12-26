"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type {
  CreateTaskInput,
  DeleteScope,
  Task,
} from "@kompose/api/routers/task/contract";
import { completedAtChange } from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { atom, useSetAtom } from "jotai";
import { useCallback } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import { useStateConfig } from "../config";
import type { HeldSave } from "../held-save";
import { keepUnchanged } from "../keep-unchanged";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion, TaskUpdateVariables } from "../subtasks";
import { questionBeforeUpdate } from "../subtasks";

export const TASK_CREATE_KEY = ["tasks", "create"] as const;
const TASK_UPDATE_KEY = ["tasks", "update"] as const;

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

interface SubtaskOrder {
  parentTaskId: string;
  /** Every subtask of the parent, in the new order. */
  subtaskIds: string[];
}

interface UseTasksQueryOptions<T> {
  enabled?: boolean;
  refetchOnMount?: boolean | "always";
  refetchOnWindowFocus?: boolean | "always";
  /**
   * The part of the list the caller reads. A caller that reads only `data`
   * is drawn again only when that part changes.
   */
  select?: (tasks: Task[]) => T;
}

export function useTasksQuery<T = Task[]>(
  options: UseTasksQueryOptions<T> = {}
) {
  const { orpc } = useStateConfig();
  return useQuery({
    ...tasksQueryOptions(orpc),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/**
 * The task mutations. Every task row calls this, so it reads no list: a row
 * that did would be drawn again whenever any task or tag changed.
 */
export function useTaskMutations() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const setQuestion = useSetAtom(taskQuestionAtom);

  const createTask = useMutation({
    mutationKey: TASK_CREATE_KEY,
    mutationFn: ({
      failureMessage: _failureMessage,
      ...task
    }: CreateTaskInput & HeldSave) => orpc.tasks.create(task),
    onError: (err, variables, context) => {
      const { description, failureMessage, title } = variables;
      if (failureMessage !== null) {
        notifyError?.(err, {
          notes: description,
          title: failureMessage ?? `Couldn't add “${title}”`,
          tryAgain: () => createTask.mutate(variables),
        });
      }
      if (context?.optimisticId) {
        // Not the list from before: it can hold another add that failed since.
        queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) =>
          old?.filter((task) => task.id !== context.optimisticId)
        );
      }
    },
    onMutate: async (task: CreateTaskInput & HeldSave) => {
      if (task.recurrence) {
        return { optimisticId: undefined };
      }

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const optimisticTags =
        task.tagIds && task.tagIds.length > 0
          ? tags.filter((tag) => task.tagIds?.includes(tag.id))
          : [];

      const optimisticId = uuidv7();
      const optimisticTask: Task = {
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: optimisticId,
        isException: false,
        links: task.links ?? [],
        parentTaskId: task.parentTaskId ?? null,
        recurrence: null,
        seriesMasterId: null,
        startDate: task.startDate ?? null,
        startTime: task.startTime ?? null,
        status: task.status ?? "todo",
        subtaskPosition: 0,
        tags: optimisticTags,
        title: task.title,
        updatedAt: now,
        userId: "optimistic",
      };

      const addRow = () =>
        queryClient.setQueryData<Task[]>(
          TASKS_QUERY_KEY,
          (old) => old && [...old, optimisticTask]
        );

      if (queryClient.getQueryData(TASKS_QUERY_KEY)) {
        await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
        addRow();
      } else {
        // A list of only this task would pass for all of them, so the row joins
        // the first load. The save ends that load, so it can't join too late.
        queryClient
          .query(tasksQueryOptions(orpc))
          .then(addRow, () => undefined);
      }

      return { optimisticId };
    },
    onSettled: () => {
      refreshQueries(queryClient, TASKS_QUERY_KEY);
    },
    onSuccess: (createdTasks, _variables, context) => {
      if (!context?.optimisticId) {
        return;
      }
      queryClient.setQueryData<Task[]>(
        TASKS_QUERY_KEY,
        (old) =>
          old && [
            ...old.filter((t) => t.id !== context.optimisticId),
            ...createdTasks,
          ]
      );
    },
  });

  const updateTask = useMutation({
    // One at a time, in order: each sends a whole description, so two quick
    // checklist ticks landing out of order would drop the first.
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    mutationFn: (input: TaskUpdateVariables) => orpc.tasks.update(input),
    onError: (err, variables, context) => {
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
      const { id, task } = variables;
      /** What the list holds of everything the edit would write. */
      const written = (tasks: Task[] = []) => {
        const current: Record<string, unknown> | undefined = tasks.find(
          (other) => other.id === id
        );
        return [...Object.keys(task), "tags"].map((key) => current?.[key]);
      };
      const before = written(
        context?.previousTasks ?? queryClient.getQueryData(TASKS_QUERY_KEY)
      );
      notifyError?.(
        err,
        // Only an editor saves a title; a tick or a move holds no words.
        task.title === undefined
          ? undefined
          : {
              hasChanged: (tasks) =>
                keepUnchanged(before, written(tasks)) !== before,
              notes: task.description,
              title: `Couldn't save “${task.title}”`,
              tryAgain: () => updateTask.mutate(variables),
            }
      );
    },
    onMutate: async ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      task,
      scope,
    }: TaskUpdateVariables) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) => {
        const before = old?.find((t) => t.id === id);
        if (!(old && before)) {
          return old;
        }
        const updated: Task = {
          ...before,
          ...task,
          ...completedAtChange(before.status, task.status, now),
          createdAt: before.createdAt,
          tags:
            task.tagIds === undefined
              ? before.tags
              : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id)),
          updatedAt: task.updatedAt ?? now,
        };
        return old.map((t) => {
          if (t.id === id) {
            return updated;
          }
          if (t.parentTaskId !== id) {
            return t;
          }
          // What the server does with the two flags.
          const moved =
            moveSubtasksInside && !isSubtaskInsideParent(t, updated)
              ? { ...t, ...moveSubtaskInsideParent(t, updated) }
              : t;
          return completeOpenSubtasks &&
            updated.status === "done" &&
            moved.status !== "done"
            ? { ...moved, completedAt: now, status: "done" }
            : moved;
        });
      });

      return { previousTasks };
    },
    onSettled: () => {
      // A refetch before the last queued save lands would undo its tick.
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      }
    },
  });

  /**
   * `updateTask.mutate`, unless `questionBeforeUpdate` has something to ask
   * first: then the app's dialog sends the update, with the answer. Stable,
   * as `mutate` is, for the memoized rows that call it.
   */
  const { mutate: sendUpdate } = updateTask;
  const updateTaskOrAsk = useCallback(
    (update: TaskUpdateVariables) => {
      const question = questionBeforeUpdate(
        queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [],
        update
      );
      if (question) {
        setQuestion(question);
      } else {
        sendUpdate(update);
      }
    },
    [queryClient, sendUpdate, setQuestion]
  );

  /** Puts a parent's subtasks in the order of `subtaskIds`. */
  const reorderSubtasks = useMutation({
    mutationFn: (input: SubtaskOrder) => orpc.tasks.reorderSubtasks(input),
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async ({ subtaskIds }: SubtaskOrder) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) =>
        old?.map((task) => {
          const index = subtaskIds.indexOf(task.id);
          return index === -1
            ? task
            : // The positions the server writes.
              { ...task, subtaskPosition: index - subtaskIds.length };
        })
      );
      return { previousTasks };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  const deleteTask = useMutation({
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) =>
      await orpc.tasks.delete({ id, scope }),
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async ({ id, scope }: { id: string; scope: DeleteScope }) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);

      queryClient.setQueryData<Task[]>(
        TASKS_QUERY_KEY,
        // The server deletes a task's subtasks with it.
        (old) => old?.filter((t) => t.id !== id && t.parentTaskId !== id)
      );

      return { previousTasks };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  const parseLink = useMutation({
    mutationFn: async (url: string) => await orpc.tasks.parseLink({ url }),
  });

  return {
    createTask,
    deleteTask,
    parseLink,
    reorderSubtasks,
    updateTask,
    updateTaskOrAsk,
  };
}
