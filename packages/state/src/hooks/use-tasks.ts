"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { planBlockWrite } from "@kompose/api/routers/task/blocks";
import type {
  BlockSchema,
  BlockSlot,
  BlockWrite,
  CreateTaskInput,
  DeleteScope,
  Task,
  UpdateTaskInput,
} from "@kompose/api/routers/task/contract";
import {
  blockWrites,
  completedAtChange,
} from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  parentRangeMessage,
} from "@kompose/api/routers/task/subtasks";
import type { QueryClient } from "@tanstack/react-query";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { atom, useSetAtom } from "jotai";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import { useStateConfig } from "../config";
import { errorMessage } from "../errors";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion } from "../subtasks";
import { outsideParent, questionBeforeUpdate } from "../subtasks";
import { addedBlock } from "../task-blocks";

// Do not return this promise from onSettled. TanStack would keep the write
// pending until the refetch ends, so the list guard would discard its result.
function refreshTasks(queryClient: QueryClient) {
  refreshQueries(queryClient, TASKS_QUERY_KEY);
}

const TASK_UPDATE_KEY = [...TASK_WRITE_KEY, "update"];

function taskUpdateOptions(queryClient: QueryClient) {
  return {
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        refreshTasks(queryClient);
      }
    },
  };
}

function parentDateError(tasks: Task[], next: Task) {
  if (!next.parentTaskId) {
    return;
  }
  const parent = tasks.find((t) => t.id === next.parentTaskId);
  return parent && outsideParent(next, parent);
}

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

interface SubtaskOrder {
  parentTaskId: string;
  /** Every subtask of the parent, in the new order. */
  subtaskIds: string[];
}

interface UseTasksQueryOptions<T> {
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
  const writeOptions = {
    mutationKey: TASK_WRITE_KEY,
    onSettled: () => refreshTasks(queryClient),
  };

  const createTask = useMutation({
    ...writeOptions,
    mutationFn: (task: CreateTaskInput) => orpc.tasks.create(task),
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async (task: CreateTaskInput) => {
      if (task.recurrence) {
        return { optimisticId: undefined, previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const optimisticTags =
        task.tagIds && task.tagIds.length > 0
          ? tags.filter((tag) => task.tagIds?.includes(tag.id))
          : [];

      const optimisticId = uuidv7();
      const optimisticTask: Task = {
        blocks: [],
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

      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) => [
        optimisticTask,
        ...(old ?? []),
      ]);

      return { optimisticId, previousTasks };
    },
    onSuccess: (createdTasks, _variables, context) => {
      if (!context?.optimisticId) {
        return;
      }
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) => {
        if (!old) {
          return createdTasks;
        }
        return old.flatMap((task) =>
          task.id === context.optimisticId ? createdTasks : task
        );
      });
    },
  });

  const updateTask = useMutation({
    // One at a time, in order: each sends a whole description, so two quick
    // checklist ticks landing out of order would drop the first.
    ...taskUpdateOptions(queryClient),
    mutationFn: (input: UpdateTaskInput) => orpc.tasks.update(input),
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      task,
      scope,
    }: UpdateTaskInput) => {
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
      const before = previousTasks?.find((t) => t.id === id);
      if (!(previousTasks && before)) {
        return;
      }
      const next = { ...before, ...task };
      const error = parentDateError(previousTasks, next);
      if (error) {
        throw new Error(error);
      }
      if (scope !== "this") {
        return;
      }
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const updated: Task = {
        ...next,
        ...completedAtChange(before.status, task.status, now),
        tags:
          task.tagIds === undefined
            ? before.tags
            : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id)),
        updatedAt: task.updatedAt ?? now,
      };
      queryClient.setQueryData<Task[]>(
        TASKS_QUERY_KEY,
        previousTasks.map((t) => {
          if (t.id === id) {
            return updated;
          }
          if (t.parentTaskId !== id) {
            return t;
          }
          const moved =
            moveSubtasksInside && !isSubtaskInsideParent(t, updated)
              ? { ...t, ...moveSubtaskInsideParent(t, updated), updatedAt: now }
              : t;
          return completeOpenSubtasks &&
            updated.status === "done" &&
            moved.status !== "done"
            ? { ...moved, completedAt: now, status: "done", updatedAt: now }
            : moved;
        })
      );
      return { previousTasks };
    },
  });

  /**
   * `updateTask.mutate`, unless `questionBeforeUpdate` has something to ask
   * first: then the app's dialog sends the update, with the answer. Stable,
   * as `mutate` is, for the memoized rows that call it.
   */
  const { mutate: sendUpdate } = updateTask;
  const updateTaskOrAsk = useCallback(
    (update: UpdateTaskInput) => {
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
    ...taskUpdateOptions(queryClient),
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
  });

  const deleteTask = useMutation({
    ...writeOptions,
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

function blockEdit(tasks: Task[], input: BlockWrite) {
  const previous = tasks.find((t) => t.id === input.taskId);
  if (!previous) {
    return "Task not found.";
  }
  const plan = planBlockWrite(previous, input);
  if (typeof plan === "string") {
    return plan;
  }
  const { schedule } = plan;
  const next = {
    ...previous,
    ...schedule,
    updatedAt: schedule.blocks.length
      ? Temporal.Now.instant()
      : previous.updatedAt,
  };
  const error = parentDateError(tasks, next);
  if (error) {
    return error;
  }
  const outside = tasks.filter(
    (t) => t.parentTaskId === next.id && !isSubtaskInsideParent(t, next)
  );
  if (outside.length) {
    return parentRangeMessage(next, outside);
  }
  return { previous, next };
}

/** A task edit and a block edit can depend on one another (split, then
 * confirm or save). Publish both immediately and send them in that order. */
export function useTaskBlocks(
  showError?: (message: string | null) => void,
  beforeWrite?: () => void
) {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const inline = useRef(showError);
  useLayoutEffect(() => {
    inline.current = showError;
    return () => {
      inline.current = undefined;
    };
  }, [showError]);

  const report = useCallback(
    (error: Error) => {
      if (inline.current) {
        inline.current(errorMessage(error));
      } else {
        notifyError?.(error);
      }
    },
    [notifyError]
  );

  const { mutate } = useMutation({
    ...taskUpdateOptions(queryClient),
    mutationFn: ({
      save,
    }: {
      save: () => Promise<Task>;
      previous: Task;
      onError?: () => void;
    }) => save(),
    onError: (err, { previous, onError }) => {
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) =>
        old?.map((task) => (task.id === previous.id ? previous : task))
      );
      report(err);
      onError?.();
    },
  });

  return useMemo(() => {
    function operation<Input, Output extends BlockWrite>(
      schema: BlockSchema<Input, Output>,
      save: (input: Output) => Promise<Task>
    ) {
      return {
        mutate(value: Input, options?: { onError?: () => void }) {
          function refuse(message: string) {
            report(new Error(message));
            options?.onError?.();
            return false;
          }
          const result = schema.safeParse(value);
          if (!result.success) {
            return refuse(result.error.issues[0]?.message ?? "Invalid block.");
          }
          const input = result.data;
          const tasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
          const edit = blockEdit(tasks, input);
          if (typeof edit === "string") {
            return refuse(edit);
          }
          const { previous, next } = edit;
          beforeWrite?.();
          inline.current?.(null);
          queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
          queryClient.setQueryData(
            TASKS_QUERY_KEY,
            tasks.map((t) => (t === previous ? next : t))
          );
          mutate({
            save: () => save(input),
            previous,
            onError: options?.onError,
          });
          return true;
        },
      };
    }

    return {
      addBlock: operation(blockWrites.addBlock, orpc.tasks.addBlock),
      splitTask: operation(blockWrites.split, orpc.tasks.split),
      updateBlock: operation(blockWrites.updateBlock, orpc.tasks.updateBlock),
      deleteBlock: operation(blockWrites.deleteBlock, orpc.tasks.deleteBlock),
    };
  }, [beforeWrite, mutate, orpc, queryClient, report]);
}

/** Keep a refused entry open. If the server rejects a save after the form
 * closed, offer the same values again unless a new entry has started. */
export function useTaskTime(taskId: string, beforeWrite?: () => void) {
  const [error, setError] = useState<string | null>(null);
  const writes = useTaskBlocks(setError, beforeWrite);
  const [adding, setAdding] = useState<BlockSlot | null>(null);
  return {
    writes,
    error,
    adding,
    open(slot: BlockSlot, today: Temporal.PlainDate, parent?: Task) {
      setError(null);
      setAdding(addedBlock(slot, today, parent));
    },
    cancel() {
      setError(null);
      setAdding(null);
    },
    submit(block: BlockSlot) {
      if (
        writes.addBlock.mutate(
          { block, taskId },
          { onError: () => setAdding((current) => current ?? block) }
        )
      ) {
        setAdding(null);
      }
    },
  };
}
