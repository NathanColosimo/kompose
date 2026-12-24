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
import { useCallback, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import { useStateConfig } from "../config";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion } from "../subtasks";
import { outsideParent, questionBeforeUpdate } from "../subtasks";

function taskWriteOptions(queryClient: QueryClient) {
  return {
    mutationKey: TASK_WRITE_KEY,
    onSettled: () => {
      // Not returned: the write would stay pending until the refetch ends,
      // so the list guard would discard its result.
      if (queryClient.isMutating({ mutationKey: TASK_WRITE_KEY }) === 1) {
        refreshQueries(queryClient, TASKS_QUERY_KEY);
      }
    },
  };
}

/** Edits go one at a time, in order: each sends a whole description, and a
 * block edit can build on the edit before it. */
const IN_ORDER = { id: "task-edit" };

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
    ...taskWriteOptions(queryClient),
    onError: (
      err: Error,
      _variables: unknown,
      context?: { previousTasks?: Task[] }
    ) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
  };

  const createTask = useMutation({
    ...writeOptions,
    mutationFn: (task: CreateTaskInput) => orpc.tasks.create(task),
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
    ...writeOptions,
    scope: IN_ORDER,
    mutationFn: (input: UpdateTaskInput) => orpc.tasks.update(input),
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
        return {};
      }
      const next = { ...before, ...task };
      const parent = previousTasks.find((t) => t.id === next.parentTaskId);
      const error = parent && outsideParent(next, parent);
      if (error) {
        throw new Error(error);
      }
      if (scope !== "this") {
        return {};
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
    ...writeOptions,
    scope: IN_ORDER,
    mutationFn: (input: SubtaskOrder) => orpc.tasks.reorderSubtasks(input),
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

/** Block writes undone per task. A write shown on top of one that later
 * failed holds a snapshot of what that failure took back. */
const undone = new Map<string, number>();

/** One block write: shown at once, then sent after the edits before it. */
function useBlockWrite<Input extends BlockWrite>(
  schema: BlockSchema<Input>,
  save: (input: Input) => Promise<Task>
) {
  const queryClient = useQueryClient();
  const { notifyError } = useStateConfig();
  return useMutation({
    ...taskWriteOptions(queryClient),
    scope: IN_ORDER,
    mutationFn: (input: Input) => save(input),
    onError: (err, { taskId }, shown) => {
      notifyError?.(err);
      const count = undone.get(taskId) ?? 0;
      if (shown?.undone !== count) {
        return;
      }
      undone.set(taskId, count + 1);
      // Only this task's row: other rows can hold edits still to be sent.
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) =>
        old?.map((task) => (task.id === taskId ? shown.previous : task))
      );
    },
    onMutate: (input: Input) => {
      const invalid = schema.safeParse(input).error?.issues[0];
      if (invalid) {
        throw new Error(invalid.message);
      }
      const tasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
      const previous = tasks.find((task) => task.id === input.taskId);
      if (!previous) {
        return;
      }
      const plan = planBlockWrite(previous, input);
      if (typeof plan === "string") {
        throw new Error(plan);
      }
      const next = {
        ...previous,
        ...plan.schedule,
        updatedAt: plan.schedule.blocks.length
          ? Temporal.Now.instant()
          : previous.updatedAt,
      };
      const parent = tasks.find((task) => task.id === next.parentTaskId);
      const outside = tasks.filter(
        (task) =>
          task.parentTaskId === next.id && !isSubtaskInsideParent(task, next)
      );
      const refusal =
        (parent && outsideParent(next, parent)) ||
        (outside.length > 0 && parentRangeMessage(next, outside));
      if (refusal) {
        throw new Error(refusal);
      }
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      queryClient.setQueryData(
        TASKS_QUERY_KEY,
        tasks.map((task) => (task === previous ? next : task))
      );
      return { previous, undone: undone.get(input.taskId) ?? 0 };
    },
  });
}

export function useTaskBlocks() {
  const { orpc } = useStateConfig();
  return {
    deleteBlock: useBlockWrite(blockWrites.deleteBlock, orpc.tasks.deleteBlock),
    splitTask: useBlockWrite(blockWrites.split, orpc.tasks.split),
    updateBlock: useBlockWrite(blockWrites.updateBlock, orpc.tasks.updateBlock),
  };
}

/** The block "Add time" is choosing, or null, and why it can't be saved. */
export function useAddTime(taskId: string, parent?: Task) {
  const { orpc } = useStateConfig();
  const { mutateAsync } = useBlockWrite(
    blockWrites.addBlock,
    orpc.tasks.addBlock
  );
  const [block, setBlock] = useState<BlockSlot | null>(null);
  const invalid =
    block && blockWrites.addBlock.shape.block.safeParse(block).error?.issues[0];
  return {
    block,
    error:
      invalid?.message ??
      (block &&
        parent &&
        outsideParent({ ...block, blocks: [], dueDate: null }, parent)),
    setBlock,
    /** Closes the form. A save the server refuses opens it again with the
     * same entry, unless a new one has started. */
    submit(added: BlockSlot) {
      setBlock(null);
      mutateAsync({
        block: { ...added, id: uuidv7() },
        firstBlockId: uuidv7(),
        taskId,
      }).catch(() => setBlock((current) => current ?? added));
    },
  };
}
