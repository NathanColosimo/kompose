"use client";

import type {
  ClientTaskInsertDecoded,
  DeleteScope,
  TaskSelectDecoded,
  TaskSnapshot,
  TaskUpdateDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { completedAtChange } from "@kompose/api/routers/task/contract";
import { projectTasks, taskById } from "@kompose/api/routers/task/occurrences";
import { taskReference } from "@kompose/api/routers/task/task-reference";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { timezoneAtom } from "../atoms/current-date";
import { tagsDataAtom } from "../atoms/tags";
import {
  TASKS_QUERY_KEY,
  taskSelectorAtom,
  tasksQueryAtom,
  tasksQueryOptions,
} from "../atoms/tasks";
import { useStateConfig } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";

// All calendar views load contiguous months. Agenda can extend either end
// without changing the selected day or the list's overdue history.
export function calendarTasks(
  snapshot: TaskSnapshot | undefined,
  windows: GoogleEventsWindow[],
  timeZone: string
) {
  const first = windows[0];
  const last = windows.at(-1);
  if (!(snapshot && first && last)) {
    return [];
  }
  const day = (instant: string) =>
    Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone).toPlainDate();
  return projectTasks(snapshot, {
    from: day(first.timeMin),
    to: day(last.timeMax),
    timeZone,
  });
}

export function useCalendarTasks(windows: GoogleEventsWindow[]) {
  const snapshot = useAtomValue(tasksQueryAtom).data;
  const timeZone = useAtomValue(timezoneAtom);
  return useMemo(
    () => calendarTasks(snapshot, windows, timeZone),
    [snapshot, windows, timeZone]
  );
}

/** Mirror a single write without materializing the rest of a series. */
export function editSnapshot(
  snapshot: TaskSnapshot,
  id: string,
  change: ((task: TaskSelectDecoded) => TaskSelectDecoded) | null
): TaskSnapshot {
  const current = taskById(snapshot, id);
  if (!current) {
    return snapshot;
  }
  const task = change?.(current) ?? null;
  const ref = taskReference.parse(id);
  if ("id" in ref) {
    return {
      ...snapshot,
      standalone: snapshot.standalone.flatMap((t) =>
        t.id === id ? (task ?? []) : t
      ),
    };
  }
  const { seriesId, originalDate } = ref;
  return {
    ...snapshot,
    series: snapshot.series.map((series) => {
      if (series.template.id !== seriesId) {
        return series;
      }
      const others = series.exceptions.filter(
        (e) => !e.originalDate.equals(originalDate)
      );
      return { ...series, exceptions: [...others, { originalDate, task }] };
    }),
  };
}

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
    select: useAtomValue(taskSelectorAtom),
    refetchOnMount: options.refetchOnMount,
    refetchOnWindowFocus: options.refetchOnWindowFocus,
  });

  const createTask = useMutation({
    mutationFn: (task: ClientTaskInsertDecoded) => orpc.tasks.create(task),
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
        queryClient.getQueryData<TaskSnapshot>(TASKS_QUERY_KEY);

      const now = Temporal.Now.instant();
      const optimisticTags =
        task.tagIds && task.tagIds.length > 0
          ? tags.filter((tag) => task.tagIds?.includes(tag.id))
          : [];

      const optimisticId = uuidv7();
      const optimisticTask: TaskSelectDecoded = {
        completedAt: task.status === "done" ? now : null,
        createdAt: now,
        description: task.description ?? null,
        dueDate: task.dueDate ?? null,
        durationMinutes: task.durationMinutes ?? 30,
        id: optimisticId,
        links: task.links ?? [],
        recurrence: null,
        seriesId: null,
        startDate: task.startDate ?? null,
        startTime: task.startTime ?? null,
        status: task.status ?? "todo",
        tags: optimisticTags,
        title: task.title,
        updatedAt: now,
        userId: "optimistic",
      };

      queryClient.setQueryData<TaskSnapshot>(
        TASKS_QUERY_KEY,
        (old) =>
          old && { ...old, standalone: [...old.standalone, optimisticTask] }
      );

      return { optimisticId, previousTasks };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
    onSuccess: (createdTasks, _variables, context) => {
      if (!context?.optimisticId) {
        return;
      }
      queryClient.setQueryData<TaskSnapshot>(TASKS_QUERY_KEY, (old) => {
        if (!old) {
          return old;
        }
        const withoutOptimistic = old.standalone.filter(
          (t) => t.id !== context.optimisticId
        );
        return { ...old, standalone: [...withoutOptimistic, ...createdTasks] };
      });
    },
  });

  const updateTask = useMutation({
    // One at a time, in order: each sends a whole description, so two quick
    // checklist ticks landing out of order would drop the first.
    mutationKey: TASK_UPDATE_KEY,
    scope: { id: "task-update" },
    mutationFn: (input: {
      id: string;
      task: TaskUpdateDecoded;
      scope: UpdateScope;
    }) => orpc.tasks.update(input),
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
      if (scope !== "this" || task.recurrence) {
        return { previousTasks: undefined };
      }

      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previousTasks =
        queryClient.getQueryData<TaskSnapshot>(TASKS_QUERY_KEY);

      queryClient.setQueryData<TaskSnapshot>(
        TASKS_QUERY_KEY,
        (old) =>
          old &&
          editSnapshot(old, id, (t) => {
            const nextTags =
              task.tagIds === undefined
                ? t.tags
                : tags.filter((tag) => (task.tagIds ?? []).includes(tag.id));

            return {
              ...t,
              ...task,
              ...completedAtChange(
                t.status,
                task.status,
                Temporal.Now.instant()
              ),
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
        queryClient.getQueryData<TaskSnapshot>(TASKS_QUERY_KEY);

      queryClient.setQueryData<TaskSnapshot>(
        TASKS_QUERY_KEY,
        (old) => old && editSnapshot(old, id, null)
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
