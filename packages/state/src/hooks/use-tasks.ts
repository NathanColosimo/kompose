"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { planBlockWrite } from "@kompose/api/routers/task/blocks";
import type {
  AddBlockInput,
  BlockSlot,
  BlockWrite,
  CreateTaskInput,
  DeleteBlockInput,
  DeleteScope,
  SplitTaskInput,
  Task,
  UpdateBlockInput,
  UpdateTaskInput,
} from "@kompose/api/routers/task/contract";
import { completedAtChange } from "@kompose/api/routers/task/contract";
import { changedFields, dayId } from "@kompose/api/routers/task/series";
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
import {
  editFollowingDays,
  haveTaskTagIdsChanged,
  startSeriesDays,
} from "../task-recurrence";

/**
 * For `onSettled` of every save that changes what the task list shows, a
 * tag's too: the last one on its way reads the list again.
 */
export function refreshAfterLastWrite(queryClient: QueryClient) {
  // Not returned: the write would stay pending until the refetch ends,
  // so the list guard would discard its result.
  if (queryClient.isMutating({ mutationKey: TASK_WRITE_KEY }) === 1) {
    refreshQueries(queryClient, TASKS_QUERY_KEY);
  }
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
  const undo = (
    err: Error,
    _variables: unknown,
    context?: { previousTasks?: Task[] }
  ) => {
    notifyError?.(err);
    // With other writes on their way, the old list would hide those too. The
    // read after the last one shows what was saved.
    if (
      context?.previousTasks &&
      queryClient.isMutating({ mutationKey: TASK_WRITE_KEY }) === 1
    ) {
      queryClient.setQueryData(TASKS_QUERY_KEY, context.previousTasks);
    }
  };
  const onSettled = () => refreshAfterLastWrite(queryClient);

  const createTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    onError: undo,
    onSettled,
    mutationFn: (task: CreateTaskInput) => orpc.tasks.create(task),
    onMutate: async (task: CreateTaskInput) => {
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
        checklist: task.checklist ?? [],
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: optimisticId,
        isException: false,
        links: task.links ?? [],
        originalDate: null,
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

      const newSeriesId = uuidv7();
      const added =
        task.recurrence && task.startDate
          ? startSeriesDays(optimisticTask, task.recurrence, newSeriesId)
          : [optimisticTask];
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) => [
        ...added,
        ...(old ?? []),
      ]);

      return { newSeriesId, optimisticId, previousTasks };
    },
    onSuccess: (createdTasks, _variables, { newSeriesId, optimisticId }) => {
      const seriesMasterId = createdTasks[0]?.seriesMasterId;
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) => {
        if (!old) {
          return createdTasks;
        }
        return old.flatMap((task) => {
          if (task.id === optimisticId) {
            return createdTasks;
          }
          // The other days of a repeating one, under the server's IDs.
          return seriesMasterId &&
            task.seriesMasterId === newSeriesId &&
            task.originalDate
            ? {
                ...task,
                id: dayId(seriesMasterId, task.originalDate),
                seriesMasterId,
              }
            : task;
        });
      });
    },
  });

  const updateTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    // Sent one at a time, in order: each sends a whole checklist.
    scope: { id: "task-edit" },
    onError: undo,
    onSettled,
    mutationFn: (input: UpdateTaskInput) => orpc.tasks.update(input),
    onMutate: ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      newSeriesId = uuidv7(),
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
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const updated: Task = {
        ...next,
        ...completedAtChange(before.status, task.status, now),
        // The server doesn't mark a day for a change to its tags alone.
        isException:
          before.isException ||
          Object.keys(task).some((key) => key !== "tagIds"),
        tags:
          task.tagIds === undefined
            ? before.tags
            : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id)),
        updatedAt: task.updatedAt ?? now,
      };
      const { originalDate, recurrence, seriesMasterId } = before;
      if (
        scope === "following" &&
        originalDate &&
        recurrence &&
        seriesMasterId
      ) {
        const { tagIds: _, ...fields } = task;
        const edit = changedFields(before, {
          ...fields,
          ...completedAtChange(before.status, task.status, now),
        });
        if (
          haveTaskTagIdsChanged(
            before.tags.map((tag) => tag.id),
            updated.tags.map((tag) => tag.id)
          )
        ) {
          edit.tags = updated.tags;
        }
        queryClient.setQueryData<Task[]>(
          TASKS_QUERY_KEY,
          editFollowingDays(
            previousTasks,
            { ...before, originalDate, recurrence, seriesMasterId },
            edit,
            newSeriesId
          )
        );
        return { previousTasks };
      }
      const shown =
        task.recurrence && updated.startDate && !seriesMasterId
          ? startSeriesDays(updated, task.recurrence, newSeriesId)
          : updated;
      queryClient.setQueryData<Task[]>(
        TASKS_QUERY_KEY,
        previousTasks.flatMap((t) => {
          if (t.id === id) {
            return shown;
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
        // The app names the series a new repeat or new dates make, so the days
        // it shows at once are the ones the server saves.
        sendUpdate({ ...update, newSeriesId: uuidv7() });
      }
    },
    [queryClient, sendUpdate, setQuestion]
  );

  /** Puts a parent's subtasks in the order of `subtaskIds`. */
  const reorderSubtasks = useMutation({
    mutationKey: TASK_WRITE_KEY,
    // Sent one at a time, in order: each sends the whole order, so the last
    // one has to land last.
    scope: { id: "task-edit" },
    onError: undo,
    onSettled,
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
    mutationKey: TASK_WRITE_KEY,
    // After the edits before it, which can make the days it deletes.
    scope: { id: "task-edit" },
    onError: undo,
    onSettled,
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) =>
      await orpc.tasks.delete({ id, scope }),
    onMutate: async ({ id, scope }: { id: string; scope: DeleteScope }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
      const task = previousTasks?.find((t) => t.id === id);
      const from = scope === "following" ? task?.originalDate : null;

      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (old) =>
        old?.filter((t) =>
          from && t.originalDate && t.seriesMasterId === task?.seriesMasterId
            ? Temporal.PlainDate.compare(t.originalDate, from) < 0
            : // The server deletes a task's subtasks with it.
              t.id !== id && t.parentTaskId !== id
        )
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

/** The writes to a task's blocks. Each is shown at once. */
export function useTaskBlocks() {
  const { orpc } = useStateConfig();
  return {
    addBlock: useBlockWrite<AddBlockInput>(orpc.tasks.addBlock),
    deleteBlock: useBlockWrite<DeleteBlockInput>(orpc.tasks.deleteBlock),
    splitTask: useBlockWrite<SplitTaskInput>(orpc.tasks.split),
    updateBlock: useBlockWrite<UpdateBlockInput>(orpc.tasks.updateBlock),
  };
}

/**
 * How many failed block writes each task has had undone. A write shown on
 * top of one that then failed must not put that one back when it fails too.
 */
const undoneWrites = new Map<string, number>();

function useBlockWrite<Input extends BlockWrite>(
  save: (input: Input) => Promise<Task>
) {
  const queryClient = useQueryClient();
  const { notifyError } = useStateConfig();
  return useMutation({
    mutationKey: TASK_WRITE_KEY,
    // Sent one at a time, in order: a write can change a block that the one
    // before it adds.
    scope: { id: "task-edit" },
    mutationFn: (input: Input) => save(input),
    onMutate: (input) => {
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
        updatedAt: Temporal.Now.instant(),
      };
      const parent = tasks.find((task) => task.id === next.parentTaskId);
      if (parent && !isSubtaskInsideParent(next, parent)) {
        throw new Error(parentRangeMessage(parent));
      }
      const outside = tasks.filter(
        (task) =>
          task.parentTaskId === next.id && !isSubtaskInsideParent(task, next)
      );
      if (outside.length > 0) {
        throw new Error(parentRangeMessage(next, outside));
      }
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      queryClient.setQueryData(
        TASKS_QUERY_KEY,
        tasks.map((task) => (task === previous ? next : task))
      );
      return { previous, undoneBefore: undoneWrites.get(input.taskId) ?? 0 };
    },
    onError: (err, { taskId }, shown) => {
      notifyError?.(err);
      const undone = undoneWrites.get(taskId) ?? 0;
      if (shown?.undoneBefore !== undone) {
        return;
      }
      undoneWrites.set(taskId, undone + 1);
      // Only this task's row: other rows can hold edits still to be sent.
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
        tasks?.map((task) => (task.id === taskId ? shown.previous : task))
      );
    },
    onSettled: () => refreshAfterLastWrite(queryClient),
  });
}

/** The block "Add time" is choosing, or null, and why it can't be saved. */
export function useAddTime(task: Task, parent?: Task) {
  const { addBlock } = useTaskBlocks();
  const [input, setInput] = useState<AddBlockInput | null>(null);
  const plan = input && planBlockWrite(task, input);
  let error: string | null = null;
  if (typeof plan === "string") {
    error = plan;
  } else if (plan && parent) {
    error = outsideParent({ ...task, ...plan.schedule }, parent);
  }
  return {
    block: input?.block ?? null,
    error,
    setBlock: (block: BlockSlot | null) =>
      setInput(
        block && {
          taskId: task.id,
          block: { ...block, id: uuidv7() },
          firstBlockId: uuidv7(),
        }
      ),
    /** Closes the form. A save the server refuses opens it again with the
     * same entry, unless a new one has started. */
    submit() {
      if (input) {
        setInput(null);
        addBlock
          .mutateAsync(input)
          .catch(() => setInput((current) => current ?? input));
      }
    },
  };
}
