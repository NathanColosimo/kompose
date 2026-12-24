import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskPresentationContext } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "../atoms/current-date";
import { useTasksQuery } from "./use-tasks";

const isTagged = (task: Task, tagId: string): boolean =>
  task.tags.some((tag) => tag.id === tagId);

/** When it became overdue: at the start of its due date, or at its start time. */
const overdueSince = (
  { dueDate, startDate, startTime }: Task,
  timeZone: string
): number =>
  Math.min(
    dueDate?.toZonedDateTime(timeZone).epochMilliseconds ??
      Number.POSITIVE_INFINITY,
    startDate && startTime
      ? startDate.toZonedDateTime({ plainTime: startTime, timeZone })
          .epochMilliseconds
      : Number.POSITIVE_INFINITY
  );

/** Overdue the longest first. */
export const sortOverdue = (overdueTasks: Task[], timeZone: string): Task[] =>
  overdueTasks.sort(
    (a, b) => overdueSince(a, timeZone) - overdueSince(b, timeZone)
  );

const compareNullablePlainDate = (
  a: Temporal.PlainDate | null,
  b: Temporal.PlainDate | null
): number => {
  // Nulls sort last so scheduled/due dates bubble to the top.
  if (a === null && b === null) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return Temporal.PlainDate.compare(a, b);
};

export function getTagTaskSections(
  tasks: readonly Task[],
  tagId: string | null,
  context: TaskPresentationContext
) {
  const overdueTasks: Task[] = [];
  const todoTasks: Task[] = [];
  const doneTasks: Task[] = [];
  if (!tagId) {
    return { doneTasks, overdueTasks, todoTasks };
  }

  // Tags show all dates, so overdue membership is always evaluated for today.
  const todayContext = { ...context, targetDate: context.today };
  for (const task of tasks) {
    if (task.seriesMasterId !== null || !isTagged(task, tagId)) {
      continue;
    }
    const { section } = deriveTaskPresentation(task, todayContext);
    if (task.status === "done") {
      doneTasks.push(task);
    } else if (section === "overdue") {
      overdueTasks.push(task);
    } else {
      todoTasks.push(task);
    }
  }

  todoTasks.sort((a, b) => {
    const dueCompare = compareNullablePlainDate(a.dueDate, b.dueDate);
    if (dueCompare !== 0) {
      return dueCompare;
    }
    const startCompare = compareNullablePlainDate(a.startDate, b.startDate);
    if (startCompare !== 0) {
      return startCompare;
    }
    return Temporal.Instant.compare(b.createdAt, a.createdAt);
  });
  doneTasks.sort((a, b) =>
    Temporal.Instant.compare(
      b.completedAt ?? b.updatedAt,
      a.completedAt ?? a.updatedAt
    )
  );

  return {
    doneTasks,
    overdueTasks: sortOverdue(overdueTasks, context.timeZone),
    todoTasks,
  };
}

export function useTagTaskSections(tagId: string | null) {
  const tasksQuery = useTasksQuery();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const nowZdt = useAtomValue(nowZonedDateTimeAtom);

  return useMemo(
    () =>
      getTagTaskSections(tasksQuery.data ?? [], tagId, {
        now: nowZdt,
        timeZone,
        today,
      }),
    [nowZdt, tagId, tasksQuery.data, timeZone, today]
  );
}
