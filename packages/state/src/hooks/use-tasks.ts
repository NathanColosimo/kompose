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
import { atom, useSetAtom } from "jotai";
import { useCallback } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import {
  TASK_WRITE_KEY,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import type { ChecklistItem } from "../checklist";
import { withoutItem } from "../checklist";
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

  const createTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    mutationFn: ({
      failureMessage: _failureMessage,
      ...task
    }: CreateTaskInput & HeldSave) => orpc.tasks.create(task),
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
    onMutate: (task: CreateTaskInput & HeldSave) => {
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
        id: uuidv7(),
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

      const change = changeList((tasks) => [optimisticTask, ...tasks]);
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
        // The first load can hold them already.
        ...tasks.filter(({ id }) => !ids.has(id)),
      ]);
    },
  });

  const updateTask = useMutation({
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: (input: TaskUpdateVariables) => orpc.tasks.update(input),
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
      task: { tagIds, ...fields },
      scope,
    }: TaskUpdateVariables) => {
      // Only optimistic update for scope="this" (single task)
      if (scope !== "this") {
        return;
      }

      const now = Temporal.Now.instant();
      const tags = queryClient.getQueryData<TagSelect[]>(TAGS_QUERY_KEY) ?? [];
      return changeList((old) => {
        const before = old.find((t) => t.id === id);
        if (!before) {
          return old;
        }
        const updated: Task = {
          ...before,
          ...fields,
          ...completedAtChange(before.status, fields.status, now),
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
    mutationFn: (input: SubtaskOrder) => orpc.tasks.reorderSubtasks(input),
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
    mutationFn: async ({ id, scope }: { id: string; scope: DeleteScope }) =>
      await orpc.tasks.delete({ id, scope }),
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

  /**
   * Takes an item off a task's saved checklist. In line with the updates, so
   * it reads the list with all of them in, and what other devices changed.
   */
  const takeOffChecklist = useMutation({
    mutationKey: TASK_WRITE_KEY,
    scope: IN_ORDER,
    mutationFn: async ({ id, item }: { id: string; item: ChecklistItem }) => {
      const { description } = await orpc.tasks.get({ id });
      const shorter = withoutItem(description ?? "", item);
      if (shorter !== (description ?? "")) {
        await orpc.tasks.update({
          id,
          scope: "this",
          task: { description: shorter },
        });
      }
    },
    onError: (err, _variables, context) => {
      notifyError?.(err);
      redo(context);
    },
    onMutate: ({ id, item }: { id: string; item: ChecklistItem }) => {
      const shorten = <T extends { description?: string | null }>(task: T) =>
        task.description
          ? { ...task, description: withoutItem(task.description, item) }
          : task;
      // A save waiting for its answer was written with the item.
      setQuestion(
        (question) =>
          question && {
            ...question,
            update:
              question.update.id === id
                ? { ...question.update, task: shorten(question.update.task) }
                : question.update,
          }
      );
      return changeList((tasks) =>
        tasks.map((task) => (task.id === id ? shorten(task) : task))
      );
    },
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
    takeOffChecklist,
    updateTask,
    updateTaskOrAsk,
  };
}
