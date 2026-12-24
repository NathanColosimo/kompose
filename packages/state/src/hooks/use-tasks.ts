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
import { todayPlainDateAtom } from "../atoms/current-date";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_CREATE_KEY,
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import type { ChangeUndoStep } from "../atoms/undo";
import {
  changeUndoStepAtom,
  offerUndoStepAtom,
  withdrawUndoStepAtom,
} from "../atoms/undo";
import { useStateConfig } from "../config";
import { ChangedSinceError, isRefused } from "../errors";
import type { HeldSave } from "../held-save";
import { keepUnchanged } from "../keep-unchanged";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion, TaskUpdateVariables } from "../subtasks";
import { questionBeforeUpdate } from "../subtasks";
import type { UndoNotice, UndoStep } from "../undo";
import {
  areAsAdded,
  changedTasks,
  describeAction,
  holdWords,
  lastingStep,
  undoDeletes,
  undoFailure,
  undoUpdates,
} from "../undo";

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

/**
 * One at a time, in order: each sends a whole description or a whole order,
 * so two landing the other way round would drop the later one.
 */
const IN_ORDER = { id: "task-update" };

/** What a write does to the task list, and the list it did it to. */
interface ListChange {
  /** What an add made. */
  added?: Task[];
  before: Task[] | undefined;
  edit: (tasks: Task[]) => Task[];
  /** What Undo offers to take back of it. */
  undoable?: UndoStep[];
}

/**
 * A new task comes with its ID, so it can be changed before the server has
 * it, and sending it again never makes a second one.
 */
type CreateTaskVariables = CreateTaskInput & HeldSave & { id: string };

type DeleteTaskVariables = Pick<TaskUpdateVariables, "id" | "offersUndo"> & {
  scope: DeleteScope;
};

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

  /** Has undo delete what an add made, unless something changed in it since. */
  const offerUndoOfAdd = (
    { id, recurrence, title }: CreateTaskVariables,
    change: ListChange
  ) => {
    const name = `“${title || "(No title)"}”`;
    const message = `Added ${name}`;
    const undo = () => {
      store.set(withdrawUndoStepAtom, id);
      if (areAsAdded(change.added ?? [], listedTasks())) {
        undoNotice?.show({ message: `Undone: ${message}` });
        deleteTask.mutate({ id, scope: recurrence ? "following" : "this" });
      } else {
        notifyError?.(
          new Error(`${name} has changed since, so it stays as it is.`)
        );
      }
    };
    store.set(offerUndoStepAtom, { id, isQuiet: true, message, undo });
  };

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
      const { description, failureMessage, id, title } = variables;
      store.set(withdrawUndoStepAtom, id);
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
        task.recurrence || tasks.some(({ id }) => id === task.id)
          ? tasks
          : [optimisticTask, ...tasks]
      );
      change.added = [optimisticTask];
      offerUndoOfAdd(task, change);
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
      change.added = created;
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
    const deleted = undoDeletes(step, listedTasks());
    if (updates.length + deleted.length > 0) {
      undoNotice?.show({ message: `Undone: ${step.message}` });
    }
    changeUndoStep({ change: () => [], id: step.id });
    const undone = new Set([
      ...updates.map(({ id }) => id),
      ...deleted.map(({ before }) => before.id),
    ]);
    // By ID: a step can have two changes of one task.
    const kept = new Map(
      step.changed
        .filter(({ before }) => !undone.has(before.id))
        .map(({ after, before }) => [before.id, (after ?? before).title])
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
    if (deleted.length > 0) {
      restoreTasks.mutate({ changed: deleted, id: step.id });
    }
    for (const update of updates) {
      updateTask.mutate(update);
    }
  };

  const changeUndoStep = (step: Omit<ChangeUndoStep, "undo">) =>
    store.set(changeUndoStepAtom, { ...step, undo });

  /** For an undo that failed: the notice says so, and offers it again. */
  const offerUndoAgain = ({ changed, id }: UndoStep, failure: Error) => {
    if (isRefused(failure)) {
      // Offered again, it would stand before the older steps for good.
      const action = describeAction(changed, store.get(todayPlainDateAtom));
      undoNotice?.show(undoFailure(action, failure));
    } else {
      changeUndoStep({
        change: (left) => [...left, ...changed],
        failure,
        id,
      });
    }
  };

  /** Offers to take back what a write did: the tick, then the edits. */
  const offerUndo = (
    change: ListChange,
    {
      isUndoQuiet: isQuiet,
      offersUndo,
    }: Pick<TaskUpdateVariables, "isUndoQuiet" | "offersUndo">,
    onlyTick = false
  ) => {
    if (offersUndo) {
      const { edits, ticks } = changedTasks(change.before ?? [], listedTasks());
      const id = offersUndo === true ? uuidv7() : offersUndo;
      const steps = [
        {
          changed: onlyTick ? [] : edits,
          id: ticks.length > 0 ? uuidv7() : id,
          isQuiet,
        },
        { changed: ticks, id },
      ].filter(({ changed }) => changed.length > 0);
      change.undoable = [...(change.undoable ?? []), ...steps];
      for (const { changed, ...step } of steps) {
        changeUndoStep({
          ...step,
          change: (earlier) => [...earlier, ...changed],
        });
      }
    }
    return change;
  };

  /** For a write that nothing can take back: undo says so. */
  const offerLastingStep = (
    change: ListChange,
    { id, title, what }: { id: string; title?: string; what?: "Deleting" }
  ) => {
    const before = change.before?.find((task) => task.id === id);
    const step = lastingStep(uuidv7(), title ?? before?.title, what);
    change.undoable = [{ changed: [], id: step.id }];
    store.set(offerUndoStepAtom, step);
  };

  /** For a write that failed. */
  const withdrawUndo = (change: ListChange | undefined) => {
    for (const { changed, id } of change?.undoable ?? []) {
      changeUndoStep({
        change: (left) => left.filter((each) => !changed.includes(each)),
        id,
      });
    }
  };

  const updateTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: async ({
      failureMessage: _failureMessage,
      isUndoQuiet: _isUndoQuiet,
      offersUndo: _offersUndo,
      undoes,
      ...input
    }: TaskUpdateVariables) => {
      await tasksMade([input.id]);
      // The list doesn't have what was written elsewhere while this waited for
      // a connection. Only asked for words: for each of many tasks undone at
      // once, it would run into the request limit.
      if (undoes && holdWords(Object.keys(input.task))) {
        const now = await orpc.tasks.get({ id: input.id });
        if (undoUpdates(undoes, [now]).length === 0) {
          throw new ChangedSinceError();
        }
      }
      return await orpc.tasks.update(input);
    },
    onError: (err, variables, context) => {
      redo(context);
      const { failureMessage, id, task, undoes } = variables;
      withdrawUndo(context);
      if (undoes) {
        // When the action wasn't saved either, there's nothing left to undo.
        if (undoUpdates(undoes, listedTasks()).length > 0) {
          offerUndoAgain(undoes, err);
        }
        return;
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
      isUndoQuiet,
      moveSubtasksInside,
      offersUndo,
      task,
      scope,
    }: TaskUpdateVariables) => {
      const { status } = task;
      // "This and following" shows once the server has made the other days,
      // except a tick, which is this day's alone.
      const { tagIds, ...fields }: TaskUpdateVariables["task"] =
        scope === "this" ? task : { status };

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      const change = changeList((old) => {
        const before = old.find((t) => t.id === id);
        if (!(before && (scope === "this" || status))) {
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
          updatedAt: fields.updatedAt ?? now,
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
      // Nothing can put back what a repeat, or a change to the days after this
      // one, replaces. A tick is this day's alone.
      const isLasting = scope !== "this" || Boolean(task.recurrence);
      if (
        isLasting &&
        offersUndo &&
        Object.keys(task).some((field) => field !== "status")
      ) {
        offerLastingStep(change, { id, title: task.title });
      }
      return offerUndo(
        change,
        {
          isUndoQuiet,
          // With another repeat the server makes this day again, under a new ID.
          offersUndo:
            (scope === "this" || task.recurrence === undefined) && offersUndo,
        },
        isLasting
      );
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
    // Or a restore could be saved before the delete it takes back.
    scope: IN_ORDER,
    mutationFn: async ({ id, scope }: DeleteTaskVariables) => {
      await tasksMade([id]);
      return await orpc.tasks.delete({ id, scope });
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      redo(context);
      withdrawUndo(context);
    },
    // What the server deletes.
    onMutate: ({ id, offersUndo, scope }: DeleteTaskVariables) => {
      // Its add has nothing left to take back.
      store.set(withdrawUndoStepAtom, id);
      const change = changeList((tasks) => {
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
      });
      if (scope === "following" && offersUndo) {
        offerLastingStep(change, { id, what: "Deleting" });
        return change;
      }
      return offerUndo(change, { offersUndo });
    },
    onSettled: readAfterLastWrite,
  });

  const restoreTasks = useMutation({
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: ({ changed }: UndoStep) =>
      orpc.tasks.restore({ tasks: changed.map(({ before }) => before) }),
    onError: (err, step, context) => {
      redo(context);
      const changed = undoDeletes(step, listedTasks());
      if (changed.length > 0) {
        offerUndoAgain({ changed, id: step.id }, err);
      }
    },
    onMutate: (step: UndoStep) =>
      changeList((tasks) =>
        // In the order the server lists them.
        [
          ...tasks,
          ...undoDeletes(step, tasks).map(({ before }) => before),
        ].sort(
          (a, b) =>
            Temporal.Instant.compare(b.createdAt, a.createdAt) ||
            a.id.localeCompare(b.id)
        )
      ),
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
