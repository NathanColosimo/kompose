import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskPresentationContext } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { subtasksUnderParents } from "@kompose/api/routers/task/subtasks";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "../atoms/current-date";
import { useTasksQuery } from "./use-tasks";

interface TaskSections {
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

  // Grouped before they're split: a subtask stays where it is when its parent
  // leaves the section.
  for (const task of subtasksUnderParents(tasks)) {
    const { inbox, section } = deriveTaskPresentation(task, context);
    if (inbox) {
      sections.inboxTasks.push(task);
    }
    if (section !== null) {
      sections[`${section}Tasks`].push(task);
    }
  }
  sections.inboxTasks = subtasksUnderParents(
    sections.inboxTasks.sort((a, b) =>
      Temporal.Instant.compare(b.updatedAt, a.updatedAt)
    )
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
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const targetDate = options.targetDate ?? today;
  const nowZdt = useAtomValue(nowZonedDateTimeAtom);

  const { inboxTasks, overdueTasks, plannedTasks, unplannedTasks, doneTasks } =
    useMemo(
      () =>
        getTaskSections(tasksQuery.data ?? [], {
          now: nowZdt,
          targetDate,
          timeZone,
          today,
        }),
      [tasksQuery.data, timeZone, targetDate, today, nowZdt]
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
