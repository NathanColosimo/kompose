"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type {
  CreateTaskInput,
  DeleteScope,
  Task,
  TaskChanges,
} from "@kompose/api/routers/task/contract";
import { completedAtChange } from "@kompose/api/routers/task/contract";
import {
  editFollowing,
  isDatedSeriesTask,
  isFollowing,
  isMadeWith,
} from "@kompose/api/routers/task/series";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import type { Mutation, QueryClient } from "@tanstack/react-query";
import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { atom, useSetAtom } from "jotai";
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
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import { errorMessage } from "../errors";
import { keepUnchanged } from "../keep-unchanged";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion, TaskUpdateVariables } from "../subtasks";
import { questionBeforeUpdate } from "../subtasks";

/** The question `updateTaskOrAsk` is waiting on, for the app's dialog. */
export const taskQuestionAtom = atom<TaskQuestion | null>(null);

/**
 * Edits and deletes, one at a time, in order. Each edit sends a whole
 * description or a whole order, so two landing the other way round would drop
 * the later one. And an edit landing after its task's delete would fail, and
 * say so about a task that's gone.
 */
const IN_ORDER = { id: "task-update" };

/** A notice's "Try again" can be pressed hours later, and sends it from here. */
const KEPT = Number.POSITIVE_INFINITY;

/** What a write does to the task list, and the list it did it to. */
interface ListChange {
  before: Task[] | undefined;
  edit: (tasks: Task[]) => Task[];
}

/**
 * A new task comes with its ID, so it can be changed before the server has
 * it, and sending it again never makes a second one.
 */
type CreateTaskVariables = CreateTaskInput & {
  /** The notice's title, unless the task's own has changed since. */
  failureMessage?: string;
  id: string;
  /** Says a failure in place of the app's notice. */
  onFail?: StateConfig["notifyError"];
};

/** An edit, or without `task` a delete. */
type TaskChange = Pick<TaskUpdateVariables, "id" | "scope"> & {
  task?: TaskChanges;
};

/** A change to a task that couldn't be added. The add's failure says it. */
class NeverAddedError extends Error {}

const isListed = (queryClient: QueryClient, id: string) =>
  queryClient
    .getQueryData<Task[]>(TASKS_QUERY_KEY)
    ?.some((task) => task.id === id);

/** The add that makes the task, on its own or as a day of a new repeat. */
const addOf = (queryClient: QueryClient, id: string) =>
  queryClient.getMutationCache().find<Task[], Error, CreateTaskVariables>({
    mutationKey: TASK_CREATE_KEY,
    predicate: ({ state }) =>
      isMadeWith(id, (state.variables as CreateTaskVariables).id),
  });

/** The edits and deletes of what an add makes, in order. */
const changesSince = (queryClient: QueryClient, addId: string) =>
  queryClient.getMutationCache().findAll({
    mutationKey: TASK_WRITE_KEY,
    predicate: ({ options, state }) => {
      const { id } = state.variables as { id?: string };
      return (
        options.mutationKey !== TASK_CREATE_KEY &&
        id !== undefined &&
        isMadeWith(id, addId)
      );
    },
  });

/**
 * Sends an add that failed again, and after it the changes made to the task
 * since. Does nothing for a task that was added.
 */
function addAgain(queryClient: QueryClient, id: string) {
  const add = addOf(queryClient, id);
  if (!(add?.state.error && add.state.variables)) {
    return;
  }
  const cache = queryClient.getMutationCache();
  const since = changesSince(queryClient, add.state.variables.id);
  // None from before one that was saved, which is newer. Also those still in
  // the queue: they come after the older ones.
  const saved = since.findLastIndex(({ state }) => state.status === "success");
  const changes = since
    .slice(saved + 1)
    .filter(({ state }) => state.error || state.isPaused);
  for (const write of [add as Mutation, ...changes]) {
    cache.remove(write);
    cache
      .build(queryClient, write.options)
      .execute(write.state.variables)
      // Each says its own failure.
      .catch(() => undefined);
  }
}

/** One that failed and is listed was made: only its answer was lost. */
function addIfLost(queryClient: QueryClient, id: string) {
  if (!isListed(queryClient, id)) {
    addAgain(queryClient, id);
  }
}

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

/** Whether the task couldn't be added. A change to it adds it again. */
export function useIsNeverAdded(id: string | undefined) {
  const failed = useMutationState({
    filters: {
      mutationKey: TASK_CREATE_KEY,
      predicate: ({ state }) =>
        id !== undefined &&
        isMadeWith(id, (state.variables as CreateTaskVariables).id),
      status: "error",
    },
    select: ({ mutationId }) => mutationId,
  });
  return failed.length > 0;
}

/**
 * The task mutations. Every task row calls this, so it reads no list: a row
 * that did would be drawn again whenever any task or tag changed.
 */
export function useTaskMutations() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const setQuestion = useSetAtom(taskQuestionAtom);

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

  /**
   * The server can't change a task, or add to it, before it has made it, on its
   * own or as a day of a new repeat. An edit's repeat needs no wait: edits and
   * deletes are `IN_ORDER`, so they come after it. They would never end waiting
   * for one that's tried again behind them.
   */
  const tasksMade = async (ids: (string | null | undefined)[]) => {
    try {
      await Promise.all(
        ids.map(async (id) => {
          const add = id && addOf(queryClient, id);
          if (!add || (add.state.error && isListed(queryClient, id))) {
            return;
          }
          await add.continue();
          if (add.state.error) {
            throw add.state.error;
          }
        })
      );
    } catch (error) {
      throw new NeverAddedError(errorMessage(error), { cause: error });
    }
  };

  const createTask = useMutation({
    gcTime: KEPT,
    mutationKey: TASK_CREATE_KEY,
    mutationFn: async ({
      failureMessage: _failureMessage,
      onFail: _onFail,
      ...task
    }: CreateTaskVariables) => {
      if (task.parentTaskId) {
        addIfLost(queryClient, task.parentTaskId);
      }
      await tasksMade([task.parentTaskId]);
      return await orpc.tasks.create(task);
    },
    onError: (err, variables, context) => {
      redo(context);
      const { failureMessage, id, onFail = notifyError } = variables;
      const later = changesSince(queryClient, id)
        // A delete that's over came before this try.
        .filter(
          ({ state }) =>
            state.status === "pending" ||
            (state.variables as TaskChange).task !== undefined
        )
        .map(({ state }) => state.variables as TaskChange)
        // A later day's own words aren't the task's.
        .filter((change) => change.id === id);
      if (
        later.some(
          ({ scope, task }) =>
            !(task || (scope === "this" && variables.recurrence))
        )
      ) {
        // Deleted since, so it's no news.
        return;
      }
      const changes: TaskChanges = Object.assign(
        {},
        ...later.map(({ task }) => task)
      );
      const { description, title } = { ...variables, ...changes };
      onFail?.(err, {
        changes: later.length > 0 ? changes : undefined,
        notes: description,
        title:
          (title === variables.title && failureMessage) ||
          `Couldn't add “${title}”`,
        tryAgain: () => addAgain(queryClient, id),
      });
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

      const added = editFollowing(
        [optimisticTask],
        // Already of its series, as on the server.
        { ...optimisticTask, seriesMasterId: task.id },
        { recurrence: task.recurrence },
        { newDaysId: task.id, now }
      );
      const change = changeList((tasks) =>
        // Sent again, it can be there already: only an answer was lost.
        tasks.some(({ id }) => id === task.id) ? tasks : [...added, ...tasks]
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

  const updateTask = useMutation({
    gcTime: KEPT,
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: async (input: TaskUpdateVariables) => {
      await tasksMade([input.id]);
      return await orpc.tasks.update(input);
    },
    onError: (err, variables, context) => {
      redo(context);
      if (err instanceof NeverAddedError) {
        return;
      }
      const { id, task } = variables;
      /** What the list holds of everything the edit would write. */
      const written = (tasks: Task[] = []) => {
        const current: Record<string, unknown> | undefined = tasks.find(
          (other) => other.id === id
        );
        return [...Object.keys(task), "tags"].map((key) => current?.[key]);
      };
      const before = written(
        context?.before ?? queryClient.getQueryData(TASKS_QUERY_KEY)
      );
      notifyError?.(
        err,
        // Only an editor saves a title; a tick or a move holds no words.
        task.title === undefined
          ? undefined
          : {
              hasChanged: (tasks) =>
                keepUnchanged(before, written(tasks)) !== before,
              notes: task.description,
              title: `Couldn't save “${task.title}”`,
              tryAgain: () => updateTask.mutate(variables),
            }
      );
    },
    onMutate: ({
      completeOpenSubtasks,
      id,
      moveSubtasksInside,
      newDaysId,
      task: { tagIds, ...fields },
      scope,
    }: TaskUpdateVariables) => {
      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      return changeList((old) => {
        const before = old.find((t) => t.id === id);
        if (!before) {
          return old;
        }
        const edit = {
          ...fields,
          ...completedAtChange(before.status, fields.status, now),
        };
        const newTags = tagIds && tags.filter((tag) => tagIds.includes(tag.id));
        const isFollowingEdit =
          scope === "following" && isDatedSeriesTask(before);
        if (isFollowingEdit || (fields.recurrence && !before.seriesMasterId)) {
          return editFollowing(old, before, edit, {
            newDaysId,
            now,
            tags: newTags,
          });
        }
        const updated: Task = {
          ...before,
          ...edit,
          // The server's rule. An edit to its series leaves such a day alone,
          // also one made before this save is answered.
          isException: before.isException || Object.keys(edit).length > 0,
          tags: newTags ?? before.tags,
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
    (edited: TaskUpdateVariables) => {
      const update = edited.task.recurrence
        ? { ...edited, newDaysId: uuidv7() }
        : edited;
      const question = questionBeforeUpdate(
        queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [],
        update
      );
      if (question) {
        setQuestion(question);
      } else {
        addIfLost(queryClient, update.id);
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
      // One that couldn't be added is no reason to drop the others' order.
      await tasksMade(input.subtaskIds).catch(() => undefined);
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
    scope: IN_ORDER,
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) => {
      // Sent even if the add failed, as only its answer may have been lost.
      await tasksMade([id]).catch(() => undefined);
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
        return scope === "following" && deleted && isDatedSeriesTask(deleted)
          ? tasks.filter((t) => !isFollowing(t, deleted))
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
