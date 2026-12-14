"use client";

import type {
  ClientTaskInsertDecoded,
  DeleteScope,
  TaskSelectDecoded,
  TaskUpdateDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import {
  clientTaskInsertCodec,
  completedAtChange,
  taskSelectCodec,
  taskUpdateCodec,
} from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import { safe } from "@orpc/client";
import type { QueryClient } from "@tanstack/react-query";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { tagsDataAtom } from "../atoms/tags";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import type { ChecklistItem } from "../checklist";
import { withoutItem } from "../checklist";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import { scheduleProblem } from "../subtasks";

/**
 * Creates and updates run one at a time, in order: each update sends a whole
 * description, so two quick checklist ticks landing out of order would drop
 * the first, and finishing a parent right after adding a subtask must reach
 * the server after the subtask does.
 */
const TASK_WRITES = {
  mutationKey: ["tasks", "write"],
  scope: { id: "task-write" },
} as const;

/** A refetch before the last queued write lands would undo its change. */
function refetchAfterLastWrite(queryClient: QueryClient) {
  if (queryClient.isMutating({ mutationKey: TASK_WRITES.mutationKey }) === 1) {
    queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
  }
}

export interface TaskUpdateVariables {
  /** When the task ends up done, finish its open subtasks too. */
  completeOpenSubtasks?: boolean;
  id: string;
  /** Move subtasks the task's new dates would leave outside them inside. */
  moveSubtasksInside?: boolean;
  scope: UpdateScope;
  task: TaskUpdateDecoded;
}

/** The server refused a parent's new dates for leaving these subtasks outside. */
class SubtasksOutsideParentError extends Error {
  readonly subtasks: { id: string; title: string }[];
  constructor(error: Error, subtasks: { id: string; title: string }[]) {
    super(error.message, { cause: error });
    this.subtasks = subtasks;
  }
}

/**
 * A question an update waits on, for the app to ask in its own dialog and
 * answer by sending `update` with the flag, or without it, or not at all.
 */
export type TaskQuestion =
  | {
      kind: "completeOpenSubtasks";
      openCount: number;
      update: TaskUpdateVariables;
    }
  | {
      kind: "moveSubtasksInside";
      subtasks: { id: string; title: string }[];
      update: TaskUpdateVariables;
    };

export const taskQuestionAtom = atom<TaskQuestion | null>(null);

/**
 * What `update` must ask before it's sent, from the cached tasks: whether to
 * finish the open subtasks of a task marked done, or to move the subtasks a
 * parent's new dates leave outside. Asked here rather than after the server
 * refuses, so the editor that sent it can keep its draft on Cancel.
 */
export function questionBeforeUpdate(
  cached: readonly TaskSelectDecoded[],
  update: TaskUpdateVariables
): TaskQuestion | null {
  const subtasks = cached.filter((task) => task.parentTaskId === update.id);
  const openCount =
    update.task.status === "done" && update.completeOpenSubtasks === undefined
      ? subtasks.filter((task) => task.status !== "done").length
      : 0;
  if (openCount > 0) {
    return { kind: "completeOpenSubtasks", openCount, update };
  }
  const parent = cached.find((task) => task.id === update.id);
  if (
    !parent ||
    update.moveSubtasksInside !== undefined ||
    // Refused before sending instead, with its reason.
    scheduleProblem(cached, update.id, update.task)
  ) {
    return null;
  }
  const { dueDate, startDate } = update.task;
  const dates = {
    dueDate: dueDate === undefined ? parent.dueDate : dueDate,
    startDate: startDate === undefined ? parent.startDate : startDate,
  };
  const outside = subtasks.filter(
    (task) => !isSubtaskInsideParent(task, dates)
  );
  return outside.length > 0
    ? {
        kind: "moveSubtasksInside",
        subtasks: outside.map(({ id, title }) => ({ id, title })),
        update,
      }
    : null;
}

interface UseTasksOptions {
  refetchOnMount?: boolean | "always";
  refetchOnWindowFocus?: boolean | "always";
}

/** Puts a parent's subtasks in the order of `subtaskIds`, at once. */
export function reorderSubtasksMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    ...TASK_WRITES,
    mutationFn: ({
      parentTaskId,
      subtaskIds,
    }: Parameters<typeof orpc.tasks.reorderSubtasks>[0]) => {
      // Queued behind adding a subtask, the order still holds the new one's
      // stand-in ID, which the server doesn't know. Left out, it stays last.
      const known = new Set(
        queryClient
          .getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY)
          ?.filter((task) => task.parentTaskId === parentTaskId)
          .map(({ id }) => id)
      );
      return orpc.tasks.reorderSubtasks({
        parentTaskId,
        subtaskIds: subtaskIds.filter((id) => known.has(id)),
      });
    },
    onError: (
      error: Error,
      _variables: unknown,
      context: { previousTasks?: TaskSelectDecoded[] } | undefined
    ) => {
      notifyError?.(error);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async ({
      subtaskIds,
    }: Parameters<typeof orpc.tasks.reorderSubtasks>[0]) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);
      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) =>
        old?.map((task) => {
          const subtaskPosition = subtaskIds.indexOf(task.id);
          return subtaskPosition === -1 ? task : { ...task, subtaskPosition };
        })
      );
      return { previousTasks };
    },
    onSettled: () => refetchAfterLastWrite(queryClient),
  };
}

/**
 * One update at a time, optimistic for one task, with the subtask rules:
 * a subtask's dates outside its parent's are refused before sending, and a
 * parent's dates the server refuses for leaving subtasks outside ask to
 * move them.
 */
export function updateTaskMutationOptions(
  queryClient: QueryClient,
  {
    ask,
    notifyError,
    orpc,
    tags,
  }: Pick<StateConfig, "notifyError" | "orpc"> & {
    ask: (question: TaskQuestion) => void;
    tags: TaskSelectDecoded["tags"];
  }
) {
  return {
    ...TASK_WRITES,
    mutationFn: async ({ task, ...variables }: TaskUpdateVariables) => {
      const { data, definedError, error } = await safe(
        orpc.tasks.update({ ...variables, task: taskUpdateCodec.encode(task) })
      );
      if (definedError?.code === "SUBTASKS_OUTSIDE_PARENT") {
        throw new SubtasksOutsideParentError(
          definedError,
          definedError.data.subtasks
        );
      }
      if (error) {
        throw error;
      }
      return data.map((t) => taskSelectCodec.parse(t));
    },
    onError: (
      err: Error,
      variables: TaskUpdateVariables,
      context: { previousTasks: TaskSelectDecoded[] | undefined } | undefined
    ) => {
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
      if (err instanceof SubtasksOutsideParentError) {
        ask({
          kind: "moveSubtasksInside",
          subtasks: err.subtasks,
          update: variables,
        });
        return;
      }
      notifyError?.(err);
    },
    onMutate: async ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      task,
      scope,
    }: TaskUpdateVariables) => {
      const cached =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY) ?? [];
      // Refused here, as the server would, so a drag snaps back at once.
      const problem = scheduleProblem(cached, id, task);
      if (problem) {
        throw new Error(problem);
      }

      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);
      const now = Temporal.Now.instant();

      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) => {
        if (!old) {
          return old;
        }
        const parent = old.find((t) => t.id === id);
        if (!parent) {
          return old;
        }
        const nextTags =
          task.tagIds === undefined
            ? parent.tags
            : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id));
        const updated: TaskSelectDecoded = {
          ...parent,
          ...task,
          ...completedAtChange(parent.status, task.status, now),
          createdAt: parent.createdAt,
          tags: nextTags,
          updatedAt: task.updatedAt ?? now,
        };
        const finishSubtasks =
          updated.status === "done" && completeOpenSubtasks;
        return old.map((t) => {
          if (t.id === id) {
            return updated;
          }
          if (t.parentTaskId !== id) {
            return t;
          }
          // What the server does with the flags, shown before it answers.
          const moved =
            moveSubtasksInside && !isSubtaskInsideParent(t, updated)
              ? { ...t, ...moveSubtaskInsideParent(t, updated) }
              : t;
          return finishSubtasks && moved.status !== "done"
            ? { ...moved, completedAt: now, status: "done", updatedAt: now }
            : moved;
        });
      });

      return { previousTasks };
    },
    onSettled: () => refetchAfterLastWrite(queryClient),
  };
}

export function useTasks(options: UseTasksOptions = {}) {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const tags = useAtomValue(tagsDataAtom);
  const setQuestion = useSetAtom(taskQuestionAtom);

  const tasksQuery = useQuery({
    ...tasksQueryOptions(orpc),
    placeholderData: keepPreviousData,
    refetchOnMount: options.refetchOnMount,
    refetchOnWindowFocus: options.refetchOnWindowFocus,
  });

  const createTask = useMutation({
    ...TASK_WRITES,
    mutationFn: async (task: ClientTaskInsertDecoded) => {
      const encoded = clientTaskInsertCodec.encode(task);
      const results = await orpc.tasks.create(encoded);
      return results.map((t) => taskSelectCodec.parse(t));
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async (task: ClientTaskInsertDecoded) => {
      if (task.recurrence) {
        return { optimisticId: undefined, previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);

      const now = Temporal.Now.instant();
      const optimisticTags =
        task.tagIds && task.tagIds.length > 0
          ? tags.filter((tag) => task.tagIds?.includes(tag.id))
          : [];

      const optimisticId = uuidv7();
      const optimisticTask: TaskSelectDecoded = {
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
        // Last among its siblings, as the server places it.
        subtaskPosition:
          Math.max(
            -1,
            ...(previousTasks ?? []).flatMap((sibling) =>
              task.parentTaskId && sibling.parentTaskId === task.parentTaskId
                ? [sibling.subtaskPosition]
                : []
            )
          ) + 1,
        tags: optimisticTags,
        title: task.title,
        updatedAt: now,
        userId: "optimistic",
      };

      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) => [
        ...(old ?? []),
        optimisticTask,
      ]);

      return { optimisticId, previousTasks };
    },
    onSettled: () => refetchAfterLastWrite(queryClient),
    onSuccess: (createdTasks, _variables, context) => {
      if (!context?.optimisticId) {
        return;
      }
      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) => {
        if (!old) {
          return createdTasks;
        }
        const withoutOptimistic = old.filter(
          (t) => t.id !== context.optimisticId
        );
        return [...withoutOptimistic, ...createdTasks];
      });
    },
  });

  const updateTask = useMutation(
    updateTaskMutationOptions(queryClient, {
      ask: setQuestion,
      notifyError,
      orpc,
      tags,
    })
  );

  const { mutate: sendUpdate } = updateTask;
  /**
   * `updateTask`, except that it first asks what `questionBeforeUpdate`
   * finds: through `taskQuestionAtom`, or `ask` for a screen that asks
   * itself. Returns whether it sent the update. Stable, so memoized rows and
   * calendar days that take it don't draw again.
   */
  const updateTaskOrAsk = useCallback(
    (
      update: TaskUpdateVariables,
      ask: (question: TaskQuestion) => void = setQuestion
    ): boolean => {
      const question = questionBeforeUpdate(
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY) ?? [],
        update
      );
      if (question) {
        ask(question);
        return false;
      }
      sendUpdate(update);
      return true;
    },
    [queryClient, sendUpdate, setQuestion]
  );

  /**
   * A subtask of `parentId` titled as `item`, then `item` leaves the parent's
   * saved notes. Only once the subtask exists, so a failed create keeps it.
   * Resolves to whether it was made.
   */
  function makeSubtaskFromItem(
    parentId: string,
    item: ChecklistItem
  ): Promise<boolean> {
    return (
      createTask
        .mutateAsync({ parentTaskId: parentId, title: item.text })
        .then(() => {
          const parent = queryClient
            .getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY)
            ?.find((task) => task.id === parentId);
          const description = parent
            ? withoutItem(parent.description, item)
            : null;
          if (description !== null) {
            updateTask.mutate({
              id: parentId,
              scope: "this",
              task: { description },
            });
          }
          return true;
        })
        // createTask's onError has already shown it.
        .catch(() => false)
    );
  }

  const reorderSubtasks = useMutation(
    reorderSubtasksMutationOptions(queryClient, { notifyError, orpc })
  );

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
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);

      queryClient.setQueryData<TaskSelectDecoded[]>(
        TASKS_QUERY_KEY,
        // A deleted task's subtasks go with it.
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
    makeSubtaskFromItem,
    reorderSubtasks,
    parseLink,
    tasksQuery,
    updateTask,
    updateTaskOrAsk,
  };
}
