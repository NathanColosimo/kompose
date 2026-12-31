import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskPresentationContext } from "@kompose/api/routers/task/presentation";
import {
  byStartTime,
  deriveTaskPresentation,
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

export interface TaskSections {
  doneTasks: Task[];
  inboxTasks: Task[];
  overdueTasks: Task[];
  plannedTasks: Task[];
  unplannedTasks: Task[];
}

export function getTaskSections(
  tasks: readonly Task[],
  context: TaskPresentationContext
): TaskSections {
  const sections: TaskSections = {
    doneTasks: [],
    inboxTasks: [],
    overdueTasks: [],
    plannedTasks: [],
    unplannedTasks: [],
  };

  for (const task of tasks) {
    const { inbox, section } = deriveTaskPresentation(task, context);
    if (inbox) {
      sections.inboxTasks.push(task);
    }
    if (section !== null) {
      sections[`${section}Tasks`].push(task);
    }
  }
  sections.inboxTasks.sort((a, b) =>
    Temporal.Instant.compare(b.updatedAt, a.updatedAt)
  );
  sections.plannedTasks.sort(byStartTime);
  return sections;
}

interface UseTaskSectionsOptions {
  targetDate?: Temporal.PlainDate;
  /** From `useCalendarTasks`, for a `targetDate` that can be far from today. */
  tasks?: Task[];
}

/**
 * Shared task sections to keep Inbox/Today parity across web and native.
 */
export function useTaskSections(options: UseTaskSectionsOptions = {}) {
  const tasksQuery = useTasksQuery();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const targetDate = options.targetDate ?? today;
  const nowZdt = useAtomValue(nowZonedDateTimeAtom);

  const sections = useMemo(() => {
    const listed = tasksQuery.data ?? [];
    return getTaskSections(
      options.tasks
        ? [
            ...options.tasks.filter((task) => task.status !== "done"),
            // The list has every done day, also one done on `targetDate`
            // whose own day is far from there.
            ...listed.filter((task) => task.status === "done"),
          ]
        : listed,
      { now: nowZdt, targetDate, timeZone, today }
    );
  }, [options.tasks, tasksQuery.data, timeZone, targetDate, today, nowZdt]);

  return { sections, tasksQuery };
}
