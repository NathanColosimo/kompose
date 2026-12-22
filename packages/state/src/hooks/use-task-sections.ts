import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskPresentationContext } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";
import { timezoneAtom, todayPlainDateAtom } from "../atoms/current-date";
import {
  listedNowAtom,
  listedTasksAtom,
  tasksByIdAtom,
} from "../atoms/kept-rows";
import { useTasksQuery } from "./use-tasks";

interface TaskSections {
  doneTasks: Task[];
  inboxTasks: Task[];
  overdueTasks: Task[];
  plannedTasks: Task[];
  unplannedTasks: Task[];
}

/**
 * `tasks` has a kept row's task as it was, which keeps it in the list it was
 * in. Another day's list goes by `current`, the tasks as they are.
 */
export function getTaskSections(
  tasks: readonly Task[],
  context: TaskPresentationContext,
  current?: ReadonlyMap<string, Task>
): TaskSections {
  const sections: TaskSections = {
    doneTasks: [],
    inboxTasks: [],
    overdueTasks: [],
    plannedTasks: [],
    unplannedTasks: [],
  };

  const place = (task: Task) => {
    const { inbox, section } = deriveTaskPresentation(task, context);
    if (inbox) {
      sections.inboxTasks.push(task);
    }
    if (section !== null) {
      sections[`${section}Tasks`].push(task);
    }
    return inbox || section !== null;
  };
  for (const task of tasks) {
    const isPlaced = place(task);
    const changed = current?.get(task.id);
    if (!isPlaced && changed && changed !== task) {
      place(changed);
    }
  }
  sections.inboxTasks.sort((a, b) =>
    Temporal.Instant.compare(b.updatedAt, a.updatedAt)
  );
  return sections;
}

interface UseTaskSectionsOptions {
  targetDate?: Temporal.PlainDate;
}

/**
 * Shared task sections to keep Inbox/Today parity across web and native.
 */
export function useTaskSections(options: UseTaskSectionsOptions = {}) {
  const tasksQuery = useTasksQuery();
  const tasks = useAtomValue(listedTasksAtom);
  const tasksById = useAtomValue(tasksByIdAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const targetDate = options.targetDate ?? today;
  const nowZdt = useAtomValue(listedNowAtom);

  const { inboxTasks, overdueTasks, plannedTasks, unplannedTasks, doneTasks } =
    useMemo(
      () =>
        getTaskSections(
          tasks,
          { now: nowZdt, targetDate, timeZone, today },
          tasksById
        ),
      [tasks, tasksById, timeZone, targetDate, today, nowZdt]
    );

  return {
    doneTasks,
    inboxTasks,
    overdueTasks,
    plannedTasks,
    tasksQuery,
    unplannedTasks,
  };
}
