import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskPresentationContext } from "@kompose/api/routers/task/presentation";
import {
  byOverdue,
  deriveTaskPresentation,
  sortSection,
} from "@kompose/api/routers/task/presentation";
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
    if ((task.seriesMasterId && task.startDate) || !isTagged(task, tagId)) {
      continue;
    }
    if (task.status === "done") {
      doneTasks.push(task);
    } else if (
      deriveTaskPresentation(task, todayContext).section === "overdue"
    ) {
      overdueTasks.push(task);
    } else {
      todoTasks.push(task);
    }
  }

  sortSection(overdueTasks, byOverdue);
  sortSection(
    todoTasks,
    (a, b) =>
      compareNullablePlainDate(a.dueDate, b.dueDate) ||
      compareNullablePlainDate(a.startDate, b.startDate)
  );
  doneTasks.sort((a, b) =>
    Temporal.Instant.compare(
      b.completedAt ?? b.updatedAt,
      a.completedAt ?? a.updatedAt
    )
  );

  return { doneTasks, overdueTasks, todoTasks };
}

export function useTagTaskSections(tagId: string | null) {
  return useTagTaskSectionsFromTasks(tagId, useTasksQuery().data);
}

export function useTagTaskSectionsFromTasks(
  tagId: string | null,
  tasks: readonly Task[] | undefined
) {
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const nowZdt = useAtomValue(nowZonedDateTimeAtom);

  return useMemo(
    () =>
      getTagTaskSections(tasks ?? [], tagId, {
        now: nowZdt,
        timeZone,
        today,
      }),
    [nowZdt, tagId, tasks, timeZone, today]
  );
}
