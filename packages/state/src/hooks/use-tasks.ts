import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { planBlockWrite } from "@kompose/api/routers/task/blocks";
import { completedAtChange } from "@kompose/api/routers/task/completion";
import type {
  AddBlockInput,
  BlockSlot,
  BlockWrite,
  CreateTaskInput,
  DeleteBlockInput,
  DeleteTaskInput,
  ReorderSubtasksInput,
  SplitTaskInput,
  Task,
  TaskList,
  UpdateBlockInput,
  UpdateTaskInput,
} from "@kompose/api/routers/task/contract";
import { sortSection } from "@kompose/api/routers/task/presentation";
import {
  changedFields,
  dayInId,
  repeatingTasks,
} from "@kompose/api/routers/task/series";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  parentRangeMessage,
} from "@kompose/api/routers/task/subtasks";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { timezoneAtom } from "../atoms/current-date";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  cachedTasks,
  changeTasks,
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

/** The last thing done, if it can be taken back. The web's Ctrl+Z reads it. */
export const lastChangeAtom = atom<{ takeBack: () => void } | null>(null);

interface UseTasksQueryOptions<T> {
  refetchOnMount?: boolean | "always";
  refetchOnWindowFocus?: boolean | "always";
  /**
   * The part of the list the caller reads. A caller that reads only `data`
   * is drawn again only when that part changes.
   */
  select?: (tasks: Task[]) => T;
}

/** One for every render, or what's worked out from it would run each time. */
const NO_TASKS: Task[] = [];

export function useTasksQuery<T = Task[]>({
  // `T` is `Task[]` without a `select`, which a default can't tell the type.
  select = (tasks) => tasks as T,
  ...options
}: UseTasksQueryOptions<T> = {}) {
  const { orpc } = useStateConfig();
  return useQuery({
    ...tasksQueryOptions(orpc),
    ...options,
    select: ({ tasks }: TaskList) => select(tasks),
  });
}

/** A task by its ID, also a day of a repeating task that isn't in `tasks`. */
function findTask({ repeats, tasks }: TaskList, id: string) {
  const day = dayInId(id);
  return (
    tasks.find((task) => task.id === id) ??
    (day
      ? repeatingTasks(repeats, day, day).find((task) => task.id === id)
      : undefined)
  );
}

export function useTask(id: string) {
  const { orpc } = useStateConfig();
  return useQuery({
    ...tasksQueryOptions(orpc),
    select: (list: TaskList) => findTask(list, id),
  });
}

/**
 * The tasks for a calendar that shows `windows` (from `monthWindows`): the
 * list, and the days of repeating tasks it leaves out, far from today. Those
 * are worked out here, since paging outruns any read. They aren't added to the
 * list: there, the old ones nobody ticked would be overdue.
 */
export function useCalendarTasks(windows: GoogleEventsWindow[]): Task[] {
  const { orpc } = useStateConfig();
  const timeZone = useAtomValue(timezoneAtom);
  const { data: { repeats, tasks = NO_TASKS } = {} } = useQuery(
    tasksQueryOptions(orpc)
  );
  const days = useMemo(() => {
    const [first] = windows;
    const last = windows.at(-1);
    if (!(repeats && first && last)) {
      return [];
    }
    const dateOf = (time: string) =>
      Temporal.Instant.from(time).toZonedDateTimeISO(timeZone).toPlainDate();
    return repeatingTasks(
      repeats,
      // A task of the day before can run past midnight.
      dateOf(first.timeMin).subtract({ days: 1 }),
      dateOf(last.timeMax)
    );
  }, [repeats, timeZone, windows]);
  return useMemo(() => {
    const ids = new Set(tasks.map(({ id }) => id));
    const added = days.filter(({ id }) => !ids.has(id));
    return added.length === 0
      ? tasks
      : // In the server's order, or a day's rows would swap on the way there.
        sortSection([...tasks, ...added], (a, b) =>
          Temporal.Instant.compare(b.createdAt, a.createdAt)
        );
  }, [days, tasks]);
}

/**
 * The task mutations. Every task row calls this, so it reads no list: a row
 * that did would be drawn again whenever any task or tag changed.
 */
export function useTaskMutations() {
  const queryClient = useQueryClient();
  const { notify, notifyError, orpc } = useStateConfig();
  const setLastChange = useSetAtom(lastChangeAtom);
  const setQuestion = useSetAtom(taskQuestionAtom);
  const undo = (
    err: Error,
    _variables: unknown,
    context?: { previous?: TaskList }
  ) => {
    notifyError?.(err);
    setLastChange(null);
    if (context?.previous) {
      queryClient.setQueryData(TASKS_QUERY_KEY, context.previous);
    }
  };
  const onSettled = () => refreshAfterLastWrite(queryClient);

  function optimisticTags(tagIds: string[]) {
    if (tagIds.length === 0) {
      return [];
    }
    const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
    return tags.filter((tag) => tagIds.includes(tag.id));
  }

  const createTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    onError: undo,
    onSettled,
    mutationFn: (task: CreateTaskInput) => orpc.tasks.create(task),
    onMutate: async (task: CreateTaskInput) => {
      if (task.recurrence) {
        return { optimisticId: undefined, previous: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY);

      const now = Temporal.Now.instant();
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
        tags: optimisticTags(task.tagIds ?? []),
        title: task.title,
        updatedAt: now,
        userId: "optimistic",
      };

      const { repeats, tasks } = previous ?? {
        repeats: { rules: [], taken: [] },
        tasks: [],
      };
      // Where the server will list it: first, or last of its task's.
      const parentId = optimisticTask.parentTaskId;
      const index = parentId
        ? tasks.findLastIndex(
            (other) => other.id === parentId || other.parentTaskId === parentId
          ) + 1
        : 0;
      queryClient.setQueryData<TaskList>(TASKS_QUERY_KEY, {
        repeats,
        tasks: [
          ...tasks.slice(0, index),
          optimisticTask,
          ...tasks.slice(index),
        ],
      });

      return { optimisticId, previous };
    },
    onSuccess: (createdTasks, _variables, context) => {
      if (!context?.optimisticId) {
        return;
      }
      changeTasks(queryClient, (tasks) =>
        tasks.flatMap((task) =>
          task.id === context.optimisticId ? createdTasks : task
        )
      );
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
      const previous = queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY);
      const before = previous && findTask(previous, id);
      if (!before) {
        return {};
      }
      const next = { ...before, ...task };
      const parent = previous.tasks.find((t) => t.id === next.parentTaskId);
      const error = parent && outsideParent(next, parent);
      if (error) {
        throw new Error(error);
      }
      if (scope !== "this") {
        return {};
      }
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const now = Temporal.Now.instant();
      const updated: Task = {
        ...next,
        ...completedAtChange(before.status, task.status, now),
        // The server marks a day as changed by any field but these two.
        isException:
          before.isException ||
          Object.keys(task).some(
            (key) => !["recurrence", "tagIds"].includes(key)
          ),
        tags:
          task.tagIds === undefined ? before.tags : optimisticTags(task.tagIds),
        updatedAt: now,
      };
      changeTasks(queryClient, (tasks) => [
        // The list has every changed day, however far from today.
        ...(tasks.includes(before) ? [] : [updated]),
        ...tasks.map((t) => {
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
            ? {
                ...moved,
                completedAt: now,
                status: "done" as const,
                updatedAt: now,
              }
            : moved;
        }),
      ]);
      const { recurrence, status, ...fields } = task;
      // One day can't leave a new repeat.
      if (recurrence || completeOpenSubtasks || moveSubtasksInside) {
        return { previous };
      }
      // Mark done in an editor also saves what was typed there. That stays.
      const written = status ? { status } : fields;
      const fieldsOf = (t: Task) => ({ ...t, tagIds: t.tags.map((g) => g.id) });
      const takeBack = () => {
        const shown = cachedTasks(queryClient)?.find((t) => t.id === id);
        if (
          !shown ||
          Object.keys(changedFields(fieldsOf(shown), written)).length > 0
        ) {
          notify?.(`“${before.title}” has changed since, so it stays as it is`);
          return;
        }
        const old = Object.entries(fieldsOf(before)).filter(
          ([field]) => field in written
        );
        updateTask.mutate({ id, scope: "this", task: Object.fromEntries(old) });
        // It has just made itself the last change, but there's no redo.
        setLastChange(null);
        notify?.(`Undone: “${before.title}”`);
      };
      setLastChange({ takeBack });
      if (status === "done") {
        notify?.(`Completed “${before.title}”`, takeBack);
      }
      return { previous };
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
        cachedTasks(queryClient) ?? [],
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
    mutationFn: (input: ReorderSubtasksInput) =>
      orpc.tasks.reorderSubtasks(input),
    onMutate: async ({ subtaskIds }: ReorderSubtasksInput) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY);
      changeTasks(queryClient, (tasks) => {
        const moved = subtaskIds.flatMap(
          (id) => tasks.find((task) => task.id === id) ?? []
        );
        return tasks.map((task) =>
          subtaskIds.includes(task.id) ? (moved.shift() ?? task) : task
        );
      });
      return { previous };
    },
  });

  const deleteTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    onError: undo,
    onSettled,
    mutationFn: async ({ id, scope }: DeleteTaskInput) =>
      await orpc.tasks.delete({ id, scope }),
    onMutate: async ({ id, scope }: DeleteTaskInput) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previous: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY);

      if (previous) {
        const { repeats, tasks } = previous;
        queryClient.setQueryData<TaskList>(TASKS_QUERY_KEY, {
          repeats: { ...repeats, taken: [...repeats.taken, id] },
          // The server deletes a task's subtasks with it.
          tasks: tasks.filter((t) => t.id !== id && t.parentTaskId !== id),
        });
      }

      return { previous };
    },
  });

  const parseLink = useMutation({
    mutationFn: (url: string) => orpc.tasks.parseLink({ url }),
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
      const tasks = cachedTasks(queryClient) ?? [];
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
      changeTasks(queryClient, () =>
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
      changeTasks(queryClient, (tasks) =>
        tasks.map((task) => (task.id === taskId ? shown.previous : task))
      );
    },
    onSettled: () => refreshAfterLastWrite(queryClient),
  });
}

/** The block "Add time" is choosing, or null, and why it can't be saved. */
export function useAddTime(task: Task, parent?: Task) {
  const { orpc } = useStateConfig();
  const addBlock = useBlockWrite<AddBlockInput>(orpc.tasks.addBlock);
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
