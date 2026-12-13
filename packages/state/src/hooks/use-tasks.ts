"use client";

import type {
  AddTaskBlockInput,
  ClientTaskInsertDecoded,
  DeleteScope,
  DeleteTaskBlockInput,
  SplitTaskInput,
  TaskSelectDecoded,
  TaskUpdateDecoded,
  UpdateScope,
  UpdateTaskBlockInput,
} from "@kompose/api/routers/task/contract";
import {
  addTaskBlockInput,
  clientTaskInsertCodec,
  completedAtChange,
  splitTaskInput,
  taskSelectCodec,
  taskUpdateCodec,
  updateTaskBlockInput,
} from "@kompose/api/routers/task/contract";
import type { QueryClient } from "@tanstack/react-query";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { tagsDataAtom } from "../atoms/tags";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import {
  applyAddBlock,
  applyDeleteBlock,
  applySplit,
  applyUpdateBlock,
} from "../task-blocks";

const TASK_UPDATE_KEY = ["tasks", "update"] as const;

interface UseTasksOptions {
  refetchOnMount?: boolean | "always";
  refetchOnWindowFocus?: boolean | "always";
}

export function useTasks(options: UseTasksOptions = {}) {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const tags = useAtomValue(tagsDataAtom);

  const tasksQuery = useQuery({
    ...tasksQueryOptions(orpc),
    placeholderData: keepPreviousData,
    refetchOnMount: options.refetchOnMount,
    refetchOnWindowFocus: options.refetchOnWindowFocus,
  });

  const createTask = useMutation({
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
        blocks: [],
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: optimisticId,
        isException: false,
        links: task.links ?? [],
        recurrence: null,
        seriesMasterId: null,
        startDate: task.startDate ?? null,
        startTime: task.startTime ?? null,
        status: task.status ?? "todo",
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
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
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

  const updateTask = useMutation({
    // One at a time, in order: each sends a whole description, so two quick
    // checklist ticks landing out of order would drop the first.
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    mutationFn: async ({
      id,
      task,
      scope,
    }: {
      id: string;
      task: TaskUpdateDecoded;
      scope: UpdateScope;
    }) => {
      const encoded = taskUpdateCodec.encode(task);
      const results = await orpc.tasks.update({
        id,
        scope,
        task: encoded,
      });
      return results.map((t) => taskSelectCodec.parse(t));
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      if (context?.previousTasks) {
        queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
      }
    },
    onMutate: async ({
      id,
      task,
      scope,
    }: {
      id: string;
      task: TaskUpdateDecoded;
      scope: UpdateScope;
    }) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);

      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) =>
        old?.map((t) => {
          if (t.id !== id) {
            return t;
          }

          const nextTags =
            task.tagIds === undefined
              ? t.tags
              : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id));

          return {
            ...t,
            ...task,
            ...completedAtChange(t.status, task.status, Temporal.Now.instant()),
            createdAt: t.createdAt,
            tags: nextTags,
            updatedAt: task.updatedAt ?? Temporal.Now.instant(),
          };
        })
      );

      return { previousTasks };
    },
    onSettled: () => {
      // A refetch before the last queued save lands would undo its tick.
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      }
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
      const previousTasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY);

      queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) =>
        old?.filter((t) => t.id !== id)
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

  return { createTask, deleteTask, parseLink, tasksQuery, updateTask };
}

/** What a block write does: the server call, and the same change in the cache. */
interface BlockWrite<Input> {
  apply: (task: TaskSelectDecoded, input: Input) => TaskSelectDecoded;
  send: (input: Input) => Promise<unknown>;
  /** Whether `task` is the one the write changes. */
  taskOf: (task: TaskSelectDecoded, input: Input) => boolean;
}

const hasBlock = (task: TaskSelectDecoded, blockId: string) =>
  task.blocks.some((block) => block.id === blockId);

/** The four block writes, keyed as `useTaskBlocks` returns them. */
export function taskBlockWrites(orpc: StateConfig["orpc"]) {
  return {
    /** Adds a block; with `confirmBlock`, "add time later" in one write. */
    addBlock: {
      apply: applyAddBlock,
      send: (input: AddTaskBlockInput) =>
        orpc.tasks.addBlock(addTaskBlockInput.encode(input)),
      taskOf: (task, input) => task.id === input.taskId,
    } satisfies BlockWrite<AddTaskBlockInput>,
    deleteBlock: {
      apply: (task, input) => applyDeleteBlock(task, input.blockId),
      send: (input: DeleteTaskBlockInput) => orpc.tasks.deleteBlock(input),
      taskOf: (task, input) => hasBlock(task, input.blockId),
    } satisfies BlockWrite<DeleteTaskBlockInput>,
    /** Replaces a timed task's slot with blocks. */
    splitTask: {
      apply: (task, input) => applySplit(task, input.blocks),
      send: (input: SplitTaskInput) =>
        orpc.tasks.split(splitTaskInput.encode(input)),
      taskOf: (task, input) => task.id === input.taskId,
    } satisfies BlockWrite<SplitTaskInput>,
    /** Moves or resizes a block, or sets, corrects or clears its worked minutes. */
    updateBlock: {
      apply: applyUpdateBlock,
      send: (input: UpdateTaskBlockInput) =>
        orpc.tasks.updateBlock(updateTaskBlockInput.encode(input)),
      taskOf: (task, input) => hasBlock(task, input.blockId),
    } satisfies BlockWrite<UpdateTaskBlockInput>,
  };
}

/**
 * A write to one task's blocks. The task changes in the cache at once, by
 * the server's rules (`apply`), and back if the write fails. Block writes
 * queue with task updates, so a refetch never lands before the last one.
 */
export function taskBlockMutationOptions<Input>(
  queryClient: QueryClient,
  { notifyError }: Pick<StateConfig, "notifyError">,
  { apply, send, taskOf }: BlockWrite<Input>
) {
  const replaceTask = (task: TaskSelectDecoded) =>
    queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) =>
      old?.map((existing) => (existing.id === task.id ? task : existing))
    );
  return {
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    mutationFn: async (input: Input) =>
      taskSelectCodec.parse(await send(input)),
    onError: (
      err: Error,
      _input: Input,
      context: { before: TaskSelectDecoded | undefined } | undefined
    ) => {
      notifyError?.(err);
      if (context?.before) {
        replaceTask(context.before);
      }
    },
    onMutate: async (input: Input) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const before = queryClient
        .getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY)
        ?.find((task) => taskOf(task, input));
      if (before) {
        replaceTask(apply(before, input));
      }
      return { before };
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      }
    },
  };
}

/**
 * Splitting a task into scheduled blocks, adding time, and changing or
 * deleting a block. See documents/task-blocks.md.
 */
export function useTaskBlocks() {
  const queryClient = useQueryClient();
  const config = useStateConfig();
  const writes = taskBlockWrites(config.orpc);
  return {
    addBlock: useMutation(
      taskBlockMutationOptions(queryClient, config, writes.addBlock)
    ),
    deleteBlock: useMutation(
      taskBlockMutationOptions(queryClient, config, writes.deleteBlock)
    ),
    splitTask: useMutation(
      taskBlockMutationOptions(queryClient, config, writes.splitTask)
    ),
    updateBlock: useMutation(
      taskBlockMutationOptions(queryClient, config, writes.updateBlock)
    ),
  };
}
