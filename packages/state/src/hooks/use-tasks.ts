"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { planBlockWrite } from "@kompose/api/routers/task/blocks";
import { completedAtChange } from "@kompose/api/routers/task/completion";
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
import { LISTED_DAYS } from "@kompose/api/routers/task/series";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  parentRangeMessage,
} from "@kompose/api/routers/task/subtasks";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { timezoneAtom, todayPlainDateAtom } from "../atoms/current-date";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import { useStateConfig } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion } from "../subtasks";
import { outsideParent, questionBeforeUpdate } from "../subtasks";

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
 * The tasks for a calendar that shows `windows` (from `monthWindows`). The
 * list has a repeating task's days around today only, so past them the
 * repeating tasks come from a read of the days shown. They aren't added to the
 * list: there, the old days nobody ticked would be overdue.
 */
export function useCalendarTasks(windows: GoogleEventsWindow[]) {
  const { orpc } = useStateConfig();
  const queryClient = useQueryClient();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const list = useTasksQuery();
  const days = windows
    .flatMap(({ timeMax, timeMin }) => [timeMin, timeMax])
    .map((time) =>
      Temporal.Instant.from(time).toZonedDateTimeISO(timeZone).toPlainDate()
    );
  const [first = today] = days;
  const last = days.at(-1) ?? today;
  const farDays =
    // The server's today, in UTC, can be the day before or after.
    first.until(today).days >= LISTED_DAYS ||
    today.until(last).days >= LISTED_DAYS
      ? // A task of the day before can run past midnight.
        { startDateMax: last, startDateMin: first.subtract({ days: 1 }) }
      : undefined;
  const far = useQuery({
    ...tasksQueryOptions(orpc, farDays),
    // A live update reads every cached list again, so only the days on screen.
    gcTime: 0,
    // Until other days are read, their list has the ones on screen, for an
    // edit to change. The calendar and the sidebar can each have read some.
    initialData:
      farDays &&
      list.data &&
      (() => [
        ...new Map(
          queryClient
            .getQueriesData<Task[]>({
              queryKey: TASKS_QUERY_KEY,
              type: "active",
            })
            .flatMap(([, listed = []]) => listed.map((task) => [task.id, task]))
        ).values(),
      ]),
    initialDataUpdatedAt: 0,
  });
  const tasks = useMemo(() => {
    if (!(list.data && far.data) || list.data === far.data) {
      return list.data ?? [];
    }
    // In the server's order, or a day's rows would swap on the way there.
    return [
      ...list.data.filter((task) => task.seriesMasterId === null),
      ...far.data.filter((task) => task.seriesMasterId !== null),
    ].sort((a, b) => Temporal.Instant.compare(b.createdAt, a.createdAt));
  }, [list.data, far.data]);
  return {
    /** Whether days may look free because they were never read. */
    hasFailed: [list, far].some(
      (query) => query.dataUpdatedAt === 0 && query.errorUpdateCount > 0
    ),
    tasks,
  };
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
    context?: { previousTasks?: [QueryKey, Task[] | undefined][] }
  ) => {
    notifyError?.(err);
    for (const [queryKey, tasks] of context?.previousTasks ?? []) {
      // A calendar that has moved on dropped its list.
      queryClient.setQueryData<Task[]>(queryKey, (list) => list && tasks);
    }
  };
  const onSettled = () => refreshAfterLastWrite(queryClient);

  const createTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    onError: undo,
    onSettled,
    mutationFn: (task: CreateTaskInput) => orpc.tasks.create(task),
    onMutate: async (task: CreateTaskInput) => {
      if (task.recurrence) {
        return { optimisticId: undefined, previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueriesData<Task[]>({
        queryKey: TASKS_QUERY_KEY,
      });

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
      task,
      scope,
    }: UpdateTaskInput) => {
      const previousTasks = queryClient.getQueriesData<Task[]>({
        queryKey: TASKS_QUERY_KEY,
      });
      const cached = previousTasks.flatMap(([, tasks = []]) => tasks);
      const before = cached.find((t) => t.id === id);
      if (!before) {
        return {};
      }
      const next = { ...before, ...task };
      const parent = cached.find((t) => t.id === next.parentTaskId);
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
      const change = (t: Task): Task => {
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
      };
      queryClient.setQueriesData<Task[]>(
        { queryKey: TASKS_QUERY_KEY },
        (tasks) =>
          tasks && [
            // The main list has every changed day, however far from today, and
            // a day can move to those a calendar shows.
            ...(tasks.some((t) => t.id === id) ? [] : [updated]),
            ...tasks.map(change),
          ]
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
    mutationKey: TASK_WRITE_KEY,
    // Sent one at a time, in order: each sends the whole order, so the last
    // one has to land last.
    scope: { id: "task-edit" },
    onError: undo,
    onSettled,
    mutationFn: (input: SubtaskOrder) => orpc.tasks.reorderSubtasks(input),
    onMutate: async ({ subtaskIds }: SubtaskOrder) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueriesData<Task[]>({
        queryKey: TASKS_QUERY_KEY,
      });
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
    onError: undo,
    onSettled,
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) =>
      await orpc.tasks.delete({ id, scope }),
    onMutate: async ({ id, scope }: { id: string; scope: DeleteScope }) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks = queryClient.getQueriesData<Task[]>({
        queryKey: TASKS_QUERY_KEY,
      });

      queryClient.setQueriesData<Task[]>(
        { queryKey: TASKS_QUERY_KEY },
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
