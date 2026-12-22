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
import { subtasksOf } from "../subtasks";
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

  for (const task of tasks) {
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

/** A subtask whose parent isn't among `tasks` keeps its place. */
function subtasksUnderParents(tasks: Task[]): Task[] {
  const subtasks = new Map<string | null, Task[]>(
    tasks.map(({ id }) => [id, []])
  );
  for (const task of tasks) {
    subtasks.get(task.parentTaskId)?.push(task);
  }
  return tasks.flatMap((task) =>
    subtasks.has(task.parentTaskId)
      ? []
      : [task, ...subtasksOf(subtasks.get(task.id) ?? [], task.id)]
  );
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
