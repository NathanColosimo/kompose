"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type {
  CreateTaskInput,
  DeleteScope,
  Task,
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
import {
  keepPreviousData,
  useMutation,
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
import { useStateConfig } from "../config";
import type { HeldSave } from "../held-save";
import { keepUnchanged } from "../keep-unchanged";
import { refreshQueries } from "../refresh-queries";
import type { TaskQuestion, TaskUpdateVariables } from "../subtasks";
import { questionBeforeUpdate } from "../subtasks";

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
   * own or as a day of a new repeat. Only a delete has to wait for an edit's
   * repeat (`TASK_WRITE_KEY`): edits are `IN_ORDER`, so one comes after it
   * anyway, and would wait forever for one tried again behind it.
   */
  const tasksMade = (
    ids: (string | null | undefined)[],
    writes: typeof TASK_WRITE_KEY | typeof TASK_CREATE_KEY = TASK_CREATE_KEY
  ) =>
    Promise.allSettled(
      queryClient
        .getMutationCache()
        .findAll({
          mutationKey: writes,
          predicate: ({ options, state }) => {
            const { id, newDaysId } = state.variables as Partial<
              Record<"id" | "newDaysId", string>
            >;
            // Of the writes that aren't an add, only a new repeat makes tasks.
            const isAdd = options.mutationKey === TASK_CREATE_KEY;
            const makes = isAdd ? id : newDaysId;
            return ids.some((each) => each && makes && isMadeWith(each, makes));
          },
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
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: async (input: TaskUpdateVariables) => {
      await tasksMade([input.id]);
      return await orpc.tasks.update(input);
    },
    onError: (err, variables, context) => {
      redo(context);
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
      await tasksMade([id], TASK_WRITE_KEY);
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
