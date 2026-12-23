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
import { atom, useSetAtom, useStore } from "jotai";
import { useCallback } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_CREATE_KEY,
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import { changeUndoStepAtom } from "../atoms/undo";
import { useStateConfig } from "../config";
import { isRefused } from "../errors";
import type { HeldSave } from "../held-save";
import { keepUnchanged } from "../keep-unchanged";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion, TaskUpdateVariables } from "../subtasks";
import { questionBeforeUpdate } from "../subtasks";
import type { UndoNotice, UndoStep } from "../undo";
import { changedTasks, undoUpdates } from "../undo";

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

/**
 * One at a time, in order: each sends a whole description or a whole order,
 * so two landing the other way round would drop the later one.
 */
const IN_ORDER = { id: "task-update" };

/** What a write does to the task list, and the list it did it to. */
interface ListChange {
  before: Task[] | undefined;
  edit: (tasks: Task[]) => Task[];
  /** What Undo offers to take back of it. */
  undoable?: UndoStep;
}

/**
 * A new task comes with its ID, so it can be changed before the server has
 * it, and sending it again never makes a second one.
 */
type CreateTaskVariables = CreateTaskInput & HeldSave & { id: string };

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

/**
 * One time for all tasks changed together, as lists sort by it and the server
 * would give each its own. Their shared ID is a UUIDv7, which starts with the
 * milliseconds it was made at.
 */
const stepTime = (offersUndo: TaskUpdateVariables["offersUndo"]) =>
  typeof offersUndo === "string"
    ? Temporal.Instant.fromEpochMilliseconds(
        Number.parseInt(offersUndo.replace("-", "").slice(0, 12), 16)
      )
    : undefined;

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
  const { orpc, notifyError, undoNotice } = useStateConfig();
  const setQuestion = useSetAtom(taskQuestionAtom);
  const store = useStore();

  /** Shows a write in the list before the server answers. */
  const changeList = (edit: ListChange["edit"]): ListChange => {
    const before = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
    queryClient.setQueryData<Task[]>(
      TASKS_QUERY_KEY,
      (tasks) => tasks && edit(tasks)
    );
    return { before, edit };
  };

  /**
   * Has a write do `edit` instead, by default nothing: the list from before
   * it, with this and every later write made again. No list from the server
   * can have landed since, so nothing else is lost.
   */
  const redo = (change: ListChange | undefined, edit?: ListChange["edit"]) => {
    if (!change) {
      return;
    }
    // Not a default of the argument: React Compiler skips the hook over it.
    change.edit = edit ?? ((listed) => listed);
    if (!change.before) {
      // An add joins the first load once that lands, doing this.
      return;
    }
    const changes = queryClient
      .getMutationCache()
      .findAll({ mutationKey: TASK_WRITE_KEY })
      .flatMap(({ state }) => (state.context as ListChange | undefined) ?? []);
    let tasks = change.before;
    for (const later of changes.slice(changes.indexOf(change))) {
      later.before = tasks;
      tasks = later.edit(tasks);
    }
    queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, tasks);
  };

  // Returns nothing: TanStack would wait for a returned read before it calls
  // the write finished, and the list drops an answer that lands during one.
  const readAfterLastWrite = () => {
    if (queryClient.isMutating({ mutationKey: TASK_WRITE_KEY }) === 1) {
      refreshQueries(queryClient, TASKS_QUERY_KEY);
    }
  };

  /** The server can't change a task, or add to it, before it has made it. */
  const tasksMade = (ids: (string | null | undefined)[]) =>
    Promise.allSettled(
      queryClient
        .getMutationCache()
        .findAll({
          mutationKey: TASK_CREATE_KEY,
          predicate: ({ state }) =>
            ids.includes((state.variables as CreateTaskVariables).id),
          status: "pending",
        })
        .map((making) => making.continue())
    );

  const createTask = useMutation({
    mutationKey: TASK_CREATE_KEY,
    mutationFn: async ({
      failureMessage: _failureMessage,
      ...task
    }: CreateTaskVariables) => {
      await tasksMade([task.parentTaskId]);
      return await orpc.tasks.create(task);
    },
    onError: (err, variables, context) => {
      const { description, failureMessage, title } = variables;
      if (failureMessage !== null) {
        notifyError?.(err, {
          notes: description,
          title: failureMessage ?? `Couldn't add “${title}”`,
          tryAgain: () => createTask.mutate(variables),
        });
      }
      redo(context);
    },
    onMutate: (task: CreateTaskVariables) => {
      if (task.recurrence) {
        return changeList((tasks) => tasks);
      }

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const optimisticTags =
        task.tagIds && task.tagIds.length > 0
          ? tags.filter((tag) => task.tagIds?.includes(tag.id))
          : [];

      const optimisticTask: Task = {
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: task.id,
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

      const change = changeList((tasks) =>
        // Sent again, it can be there already: only an answer was lost.
        tasks.some(({ id }) => id === task.id)
          ? tasks
          : [optimisticTask, ...tasks]
      );
      if (!change.before) {
        // A list of only this task would pass for all of them, so the row joins
        // the first load. The save ends that load, so it can't join too late.
        queryClient.query(tasksQueryOptions(orpc)).then(
          () => Object.assign(change, changeList(change.edit)),
          () => undefined
        );
      }
      return change;
    },
    onSettled: readAfterLastWrite,
    onSuccess: (created, _variables, change) => {
      const ids = new Set(created.map(({ id }) => id));
      redo(change, (tasks) => [
        ...created,
        ...tasks.filter(({ id }) => !ids.has(id)),
      ]);
    },
  });

  const listedTasks = () =>
    queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];

  /** Takes a step back, except for a task that has changed since. */
  const undo = (step: UndoNotice & UndoStep) => {
    const updates = undoUpdates(step, listedTasks());
    if (updates.length > 0) {
      undoNotice?.show({ message: `Undone: ${step.message}` });
    }
    changeUndoStep(step.id, () => []);
    // By ID: a step can have two changes of one task.
    const kept = new Map(
      step.changed
        .filter(({ after }) => !updates.some(({ id }) => id === after.id))
        .map(({ after }) => [after.id, after.title])
    );
    if (kept.size > 0) {
      const [title] = kept.values();
      notifyError?.(
        new Error(
          kept.size === 1
            ? `“${title}” has changed since, so it stays as it is.`
            : `“${title}” and ${kept.size - 1} more have changed since, so they stay as they are.`
        )
      );
    }
    for (const update of updates) {
      updateTask.mutate(update);
    }
  };

  const changeUndoStep = (
    id: string,
    change: (changed: UndoStep["changed"]) => UndoStep["changed"]
  ) => store.set(changeUndoStepAtom, { change, id, undo });

  const updateTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: async ({
      failureMessage: _failureMessage,
      offersUndo,
      task,
      undoes: _undoes,
      ...input
    }: TaskUpdateVariables) => {
      await tasksMade([input.id]);
      return await orpc.tasks.update({
        ...input,
        task: { updatedAt: stepTime(offersUndo), ...task },
      });
    },
    onError: (err, variables, context) => {
      redo(context);
      const { failureMessage, id, task, undoes } = variables;
      const undoable = context?.undoable;
      if (undoable) {
        changeUndoStep(undoable.id, (changed) =>
          changed.filter((each) => !undoable.changed.includes(each))
        );
      }
      // Not when refused: it would stand before the older steps for good. And
      // when the action wasn't saved either, there's nothing left to undo.
      if (
        undoes &&
        !isRefused(err) &&
        undoUpdates(undoes, listedTasks()).length > 0
      ) {
        changeUndoStep(undoes.id, (left) => [...left, ...undoes.changed]);
      }
      /** What the list holds of everything the edit would write. */
      const written = (tasks: Task[] = []) => {
        const current: Record<string, unknown> | undefined = tasks.find(
          (other) => other.id === id
        );
        return Object.keys(task).map(
          (key) => current?.[key === "tagIds" ? "tags" : key]
        );
      };
      const before = written(
        context?.before ?? queryClient.getQueryData(TASKS_QUERY_KEY)
      );
      notifyError?.(
        err,
        // Only an editor's save has one; a tick or a move is soon done again.
        failureMessage
          ? {
              hasChanged: (tasks) =>
                keepUnchanged(before, written(tasks)) !== before,
              notes: task.description,
              title: failureMessage,
              tryAgain: () => updateTask.mutate(variables),
            }
          : undefined
      );
    },
    onMutate: ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      offersUndo,
      task,
      scope,
    }: TaskUpdateVariables) => {
      const { status } = task;
      if (scope !== "this" && !status) {
        return;
      }
      // "This and following" shows once the server has made the other days,
      // except a tick, which is this day's alone.
      const { tagIds, ...fields }: TaskUpdateVariables["task"] =
        scope === "this" ? task : { status };

      const now =
        task.updatedAt ?? stepTime(offersUndo) ?? Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const change = changeList((old) => {
        const before = old.find((t) => t.id === id);
        if (!before) {
          return old;
        }
        const updated: Task = {
          ...before,
          ...completedAtChange(before.status, fields.status, now),
          ...fields,
          createdAt: before.createdAt,
          tags: tagIds
            ? tags.filter((tag) => tagIds.includes(tag.id))
            : before.tags,
          updatedAt: now,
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
      // With another repeat the server makes this day again, under a new ID.
      if (offersUndo && (scope === "this" || task.recurrence === undefined)) {
        const changed = changedTasks(change.before ?? [], listedTasks());
        const step = offersUndo === true ? uuidv7() : offersUndo;
        change.undoable = { changed, id: step };
        changeUndoStep(step, (earlier) => [...earlier, ...changed]);
      }
      return change;
    },
    onSettled: readAfterLastWrite,
  });

  /**
   * `updateTask.mutate`, unless `questionBeforeUpdate` has something to ask
   * first: then the app's dialog sends the update, with the answer. Stable,
   * as `mutate` is, for the memoized rows that call it.
   */
  const { mutate: sendUpdate } = updateTask;
  const updateTaskOrAsk = useCallback(
    (update: TaskUpdateVariables) => {
      if (Object.keys(update.task).length === 0) {
        // Saved from an editor with nothing edited.
        return;
      }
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
    scope: IN_ORDER,
    mutationFn: async (input: SubtaskOrder) => {
      await tasksMade(input.subtaskIds);
      return await orpc.tasks.reorderSubtasks(input);
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      redo(context);
    },
    onMutate: ({ subtaskIds }: SubtaskOrder) =>
      changeList((tasks) =>
        tasks.map((task) => {
          const index = subtaskIds.indexOf(task.id);
          return index === -1
            ? task
            : // The positions the server writes.
              { ...task, subtaskPosition: index - subtaskIds.length };
        })
      ),
    onSettled: readAfterLastWrite,
  });

  const deleteTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) => {
      await tasksMade([id]);
      return await orpc.tasks.delete({ id, scope });
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      redo(context);
    },
    // What the server deletes.
    onMutate: ({ id, scope }: { id: string; scope: DeleteScope }) =>
      changeList((tasks) => {
        const deleted = tasks.find((t) => t.id === id);
        const from = deleted?.startDate;
        return scope === "following" && deleted?.seriesMasterId && from
          ? tasks.filter(
              (t) =>
                t.seriesMasterId !== deleted.seriesMasterId ||
                !t.startDate ||
                Temporal.PlainDate.compare(t.startDate, from) < 0
            )
          : tasks.filter((t) => t.id !== id && t.parentTaskId !== id);
      }),
    onSettled: readAfterLastWrite,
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
