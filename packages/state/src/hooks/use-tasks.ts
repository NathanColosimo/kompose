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
  repeatDays,
  repeatingTasks,
} from "@kompose/api/routers/task/series";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  parentRangeMessage,
} from "@kompose/api/routers/task/subtasks";
import type { QueryClient, UseQueryResult } from "@tanstack/react-query";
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
import { isRefusal } from "../errors";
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
    void refreshQueries(queryClient, TASKS_QUERY_KEY);
  }
}

/**
 * For every save of a task. Without an answer it's sent again: the server
 * makes the same task or block only once. One at a time, in order: each sends
 * a whole checklist or order, and one can change what the one before it adds.
 */
const TASK_WRITE = {
  mutationKey: TASK_WRITE_KEY,
  retry: (_failures: number, error: Error) => !isRefusal(error),
  scope: { id: "task-edit" },
};

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

/** The last thing done, if it can be taken back. The web's Ctrl+Z reads it. */
export const lastChangeAtom = atom<{ takeBack: () => void } | null>(null);

interface TasksQueryOptions {
  refetchOnMount?: boolean | "always";
  refetchOnWindowFocus?: boolean | "always";
}

interface TasksQuerySelect<T> {
  /**
   * The part of the list the caller reads. A caller that reads only `data`
   * is drawn again only when that part changes.
   */
  select: (tasks: Task[]) => T;
}

/** One for every render, or what's worked out from it would run each time. */
const NO_TASKS: Task[] = [];

const everyTask = (tasks: Task[]) => tasks;

export function useTasksQuery<T>(
  options: TasksQueryOptions & TasksQuerySelect<T>
): UseQueryResult<T>;
export function useTasksQuery(
  options?: TasksQueryOptions & { select?: never }
): UseQueryResult<Task[]>;
export function useTasksQuery({
  // Not written out here, where it makes React Compiler skip the hook.
  select = everyTask,
  ...options
}: TasksQueryOptions & Partial<TasksQuerySelect<unknown>> = {}) {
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

/** A task's fields, with its tags as an update sends them. */
const fieldsOf = (task: Task) => ({
  ...task,
  tagIds: task.tags.map((tag) => tag.id),
});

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
 * `current` with what a refused save had changed, from `previous` to `shown`,
 * as it was before. What later saves changed, added, moved or deleted stays:
 * those are still to be sent, and the list is only read again after the last.
 */
function withoutRefused(
  current: TaskList,
  previous: TaskList,
  shown: TaskList
): TaskList {
  const before = new Map(previous.tasks.map((task) => [task.id, task]));
  const then = new Map(shown.tasks.map((task) => [task.id, task]));
  const tasks = current.tasks.flatMap((task) =>
    task === then.get(task.id) ? (before.get(task.id) ?? []) : task
  );
  const placeOf = ({ id }: Task) => tasks.findIndex((task) => task.id === id);
  // One it deleted goes back under the nearest still there that it was under.
  // With none, it was on top, where a task added since may be now.
  for (const [index, task] of previous.tasks.entries()) {
    if (then.has(task.id) || placeOf(task) !== -1) {
      continue;
    }
    const above = previous.tasks
      .slice(0, index)
      .map(placeOf)
      .findLast((other) => other !== -1);
    const below = previous.tasks
      .slice(index + 1)
      .map(placeOf)
      .find((other) => other !== -1);
    const place = above === undefined ? below : above + 1;
    tasks.splice(place ?? tasks.length, 0, task);
  }
  const taken = current.repeats.taken.filter(
    (id) =>
      previous.repeats.taken.includes(id) || !shown.repeats.taken.includes(id)
  );
  return { repeats: { ...current.repeats, taken }, tasks };
}

/** `tasks` with those of `ids` in that order, in the places they hold between them. */
function inOrder(tasks: Task[], ids: string[]): Task[] {
  const moved = ids.flatMap((id) => tasks.find((task) => task.id === id) ?? []);
  return tasks.map((task) =>
    ids.includes(task.id) ? (moved.shift() ?? task) : task
  );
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
  const readList = () => queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY);
  const undo = (
    err: Error,
    context?: { previous?: TaskList; shown?: TaskList },
    tryAgain?: () => void
  ) => {
    // Without a context it was refused here, as it would be again.
    notifyError?.(err, context && tryAgain);
    setLastChange(null);
    const { previous, shown } = context ?? {};
    if (previous && shown) {
      queryClient.setQueryData<TaskList>(
        TASKS_QUERY_KEY,
        (current) => current && withoutRefused(current, previous, shown)
      );
    }
  };
  const onSettled = () => refreshAfterLastWrite(queryClient);

  /** Whether what `update` is about isn't as in `task` any more. Says so too. */
  const hasChangedSince = (task: Task, update: object) => {
    const shown = cachedTasks(queryClient)?.find((t) => t.id === task.id);
    const hasChanged =
      !shown ||
      Object.keys(changedFields(fieldsOf(task), fieldsOf(shown))).some(
        (field) => field in update
      );
    if (hasChanged) {
      notify?.(`“${task.title}” has changed since, so it stays as it is`);
    }
    return hasChanged;
  };

  function optimisticTags(tagIds: string[]) {
    if (tagIds.length === 0) {
      return [];
    }
    const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
    return tags.filter((tag) => tagIds.includes(tag.id));
  }

  const create = useMutation({
    ...TASK_WRITE,
    onError: (err, task, context) =>
      undo(err, context, () => create.mutate(task)),
    onSettled,
    mutationFn: (task: CreateTaskInput & { id: string }) =>
      orpc.tasks.create(task),
    onMutate: async (task: CreateTaskInput & { id: string }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = readList();

      const now = Temporal.Now.instant();
      const [firstDay] =
        task.recurrence && task.startDate
          ? repeatDays(task.recurrence, task.startDate)
          : [];
      const startDate = firstDay ?? task.startDate ?? null;
      const optimisticTask: Task = {
        blocks: [],
        checklist: task.checklist ?? [],
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: task.id,
        isException: false,
        links: task.links ?? [],
        originalDate: task.recurrence ? startDate : null,
        parentTaskId: task.parentTaskId ?? null,
        recurrence: task.recurrence ?? null,
        seriesMasterId: task.recurrence ? task.id : null,
        startDate,
        startTime: task.startTime ?? null,
        status: task.status ?? "todo",
        subtaskPosition: 0,
        tags: optimisticTags(task.tagIds ?? []),
        title: task.title,
        updatedAt: now,
        userId: "optimistic",
      };

      changeTasks(queryClient, (tasks) => {
        // Where the server will list it: first, or last of its task's.
        const parentId = optimisticTask.parentTaskId;
        const index = parentId
          ? tasks.findLastIndex(
              (other) =>
                other.id === parentId || other.parentTaskId === parentId
            ) + 1
          : 0;
        return [
          ...tasks.slice(0, index),
          optimisticTask,
          ...tasks.slice(index),
        ].map((other) =>
          other.id === parentId && task.parentChecklist
            ? { ...other, checklist: task.parentChecklist, updatedAt: now }
            : other
        );
      });

      return { previous, shown: readList() };
    },
  });
  // With an ID from the start, a task can be changed before the server has it.
  const createTask = {
    mutate: (task: CreateTaskInput) => {
      const id = uuidv7();
      create.mutate({ ...task, id });
      return id;
    },
    mutateAsync: (task: CreateTaskInput) =>
      create.mutateAsync({ ...task, id: uuidv7() }),
  };

  const updateTask = useMutation({
    ...TASK_WRITE,
    onError: (err, input, context) =>
      undo(err, context, () => {
        // The message stays, and a later change is the one that's meant.
        const task = context?.previous && findTask(context.previous, input.id);
        if (!(task && hasChangedSince(task, input.task))) {
          updateTask.mutate(input);
        }
      }),
    onSettled,
    mutationFn: (input: UpdateTaskInput) => orpc.tasks.update(input),
    onMutate: ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      task,
      scope,
    }: UpdateTaskInput) => {
      const previous = readList();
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
      void queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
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
      const shown = readList();
      const { recurrence, status, ...fields } = task;
      // One day can't leave a new repeat.
      if (recurrence || completeOpenSubtasks || moveSubtasksInside) {
        return { previous, shown };
      }
      // Mark done in an editor also saves what was typed there. That stays.
      const written = status ? { status } : fields;
      const takeBack = () => {
        if (hasChangedSince(updated, written)) {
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
      return { previous, shown };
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

  const shownOrder = (ids: string[]) =>
    (cachedTasks(queryClient) ?? []).flatMap(({ id }) =>
      ids.includes(id) ? id : []
    );
  /** Puts a parent's subtasks in the order of `subtaskIds`. */
  const reorderSubtasks = useMutation({
    ...TASK_WRITE,
    onError: (err, { subtaskIds }, before) => {
      undo(err);
      // Moved again since, they stay as they are now.
      if (before && String(shownOrder(subtaskIds)) === String(subtaskIds)) {
        changeTasks(queryClient, (tasks) => inOrder(tasks, before));
      }
    },
    onSettled,
    mutationFn: (input: ReorderSubtasksInput) =>
      orpc.tasks.reorderSubtasks(input),
    onMutate: async ({ subtaskIds }: ReorderSubtasksInput) => {
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const before = shownOrder(subtaskIds);
      changeTasks(queryClient, (tasks) => inOrder(tasks, subtaskIds));
      return before;
    },
  });

  const deleteTask = useMutation({
    ...TASK_WRITE,
    onError: (err, _input, context) => undo(err, context),
    onSettled,
    mutationFn: async ({ id, scope }: DeleteTaskInput) =>
      await orpc.tasks.delete({ id, scope }),
    onMutate: async ({ id, scope }: DeleteTaskInput) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return { previous: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = readList();

      if (previous) {
        const { repeats, tasks } = previous;
        queryClient.setQueryData<TaskList>(TASKS_QUERY_KEY, {
          repeats: { ...repeats, taken: [...repeats.taken, id] },
          // The server deletes a task's subtasks with it.
          tasks: tasks.filter((t) => t.id !== id && t.parentTaskId !== id),
        });
      }

      return { previous, shown: readList() };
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
    ...TASK_WRITE,
    mutationFn: (input: Input) => save(input),
    onMutate: (input) => {
      const tasks = cachedTasks(queryClient) ?? [];
      const previous = tasks.find((task) => task.id === input.taskId);
      if (!previous) {
        return;
      }
      const plan = planBlockWrite(previous, input);
      if (typeof plan === "string") {
        // oxlint-disable-next-line unicorn/prefer-type-error -- A string is why the plan was refused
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
      void queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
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
  const addTime = useBlockWrite((write: AddBlockInput | SplitTaskInput) =>
    "blocks" in write ? orpc.tasks.split(write) : orpc.tasks.addBlock(write)
  );
  const [input, setInput] = useState<AddBlockInput | SplitTaskInput | null>(
    null
  );
  const plan = input && planBlockWrite(task, input);
  let error: string | null = null;
  if (typeof plan === "string") {
    error = plan;
  } else if (plan && parent) {
    error = outsideParent({ ...task, ...plan.schedule }, parent);
  }
  return {
    block:
      (input && "blocks" in input ? input.blocks.at(-1) : input?.block) ?? null,
    error,
    setBlock: (block: BlockSlot | null) => {
      if (!block) {
        setInput(null);
        return;
      }
      const added = { ...block, id: uuidv7() };
      const { durationMinutes, startDate, startTime } = task;
      setInput(
        task.blocks.length > 0
          ? { block: added, firstBlockId: uuidv7(), taskId: task.id }
          : {
              // The time shown, saved or not, is the first block.
              blocks:
                startDate && startTime
                  ? [
                      { durationMinutes, id: uuidv7(), startDate, startTime },
                      added,
                    ]
                  : [added],
              taskId: task.id,
            }
      );
    },
    /** Closes the form. A save the server refuses opens it again with the
     * same entry, unless a new one has started. */
    submit: () => {
      if (input) {
        setInput(null);
        addTime
          .mutateAsync(input)
          .catch(() => setInput((current) => current ?? input));
      }
    },
  };
}
