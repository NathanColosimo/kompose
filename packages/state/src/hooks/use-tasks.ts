"use client";

import {
  compareBlockStart,
  mirroredBlock,
} from "@kompose/api/routers/task/blocks";
import type {
  AddTaskBlockInput,
  ClientTaskInsertDecoded,
  DeleteScope,
  SplitTaskInput,
  TaskBlockDecoded,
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
import { atom, useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { nowZonedDateTimeAtom } from "../atoms/current-date";
import { tagsDataAtom } from "../atoms/tags";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import type { BlockState } from "../task-blocks";
import { blockState } from "../task-blocks";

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

/**
 * Splitting a task into scheduled blocks, adding time, and changing or
 * deleting a block (documents/task-blocks.md). Each write puts the task the
 * server returns in the cache. Only moving or confirming a block shows at
 * once (and goes back if the write fails): the others wait, so the server's
 * fold and mirror rules live in one place and a new block has its real ID
 * before it can be dragged. Block writes queue with task
 * updates, so an editor's save lands first and a refetch never lands before
 * the last one.
 */
export function taskBlockMutations(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  const replaceTask = (task: TaskSelectDecoded) =>
    queryClient.setQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY, (old) =>
      old?.map((existing) => (existing.id === task.id ? task : existing))
    );
  /**
   * Shows a change to one block at once, on the task as the cache has it
   * now. The blocks stay in start order and the task's slot moves on with
   * them, as the server's will: an edit saved before the answer would
   * otherwise move the wrong block. Returns the block as it was.
   */
  const changeBlock = (blockId: string, block: Partial<TaskBlockDecoded>) => {
    const owner = queryClient
      .getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY)
      ?.find((task) => task.blocks.some((each) => each.id === blockId));
    if (!owner) {
      return;
    }
    const blocks = owner.blocks
      .map((each) => (each.id === blockId ? { ...each, ...block } : each))
      .sort(compareBlockStart);
    const shown = mirroredBlock(blocks);
    replaceTask({
      ...owner,
      blocks,
      ...(shown && {
        durationMinutes: shown.durationMinutes,
        startDate: shown.startDate,
        startTime: shown.startTime,
      }),
    });
    return owner.blocks.find((each) => each.id === blockId);
  };
  const write = <Input>(send: (input: Input) => Promise<unknown>) => ({
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    mutationFn: async (input: Input) =>
      taskSelectCodec.parse(await send(input)),
    onError: (err: Error) => notifyError?.(err),
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      }
    },
    // An earlier answer would hide a later write's change until it lands.
    onSuccess: (task: TaskSelectDecoded) => {
      if (queryClient.isMutating({ mutationKey: TASK_UPDATE_KEY }) === 1) {
        replaceTask(task);
      }
    },
  });

  return {
    /** With `confirmBlock`, "add time later" in one write. */
    addBlock: write((input: AddTaskBlockInput) =>
      orpc.tasks.addBlock(addTaskBlockInput.encode(input))
    ),
    deleteBlock: write((input: { blockId: string }) =>
      orpc.tasks.deleteBlock(input)
    ),
    splitTask: write((input: SplitTaskInput) =>
      orpc.tasks.split(splitTaskInput.encode(input))
    ),
    updateBlock: {
      ...write((input: UpdateTaskBlockInput) =>
        orpc.tasks.updateBlock(updateTaskBlockInput.encode(input))
      ),
      onError: (
        err: Error,
        { blockId }: UpdateTaskBlockInput,
        context: { before: TaskBlockDecoded | undefined } | undefined
      ) => {
        notifyError?.(err);
        // Only this block goes back: another write's change since stays.
        if (context?.before) {
          changeBlock(blockId, context.before);
        }
      },
      onMutate: async ({ block, blockId }: UpdateTaskBlockInput) => {
        await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
        return { before: changeBlock(blockId, block) };
      },
    },
  };
}

export function useTaskBlocks() {
  const queryClient = useQueryClient();
  const mutations = taskBlockMutations(queryClient, useStateConfig());
  return {
    addBlock: useMutation(mutations.addBlock),
    deleteBlock: useMutation(mutations.deleteBlock),
    splitTask: useMutation(mutations.splitTask),
    updateBlock: useMutation(mutations.updateBlock),
  };
}

/**
 * A split task's block's state, drawn again only when it changes: an
 * unconfirmed block turns "needs confirming" as it ends. Null for a task's
 * own slot.
 */
export function useBlockState(
  block: TaskBlockDecoded | null,
  timeZone: string
): BlockState | null {
  const stateAtom = useMemo(
    () =>
      atom((get) =>
        block
          ? blockState(block, { now: get(nowZonedDateTimeAtom), timeZone })
          : null
      ),
    [block, timeZone]
  );
  return useAtomValue(stateAtom);
}
