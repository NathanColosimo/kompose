import type { Task } from "@kompose/api/routers/task/contract";
import type {
  TaskPresentation,
  TaskPresentationContext,
} from "@kompose/api/routers/task/presentation";
import {
  byOverdue,
  byStartTime,
  deriveTaskPresentation,
  sortSection,
} from "@kompose/api/routers/task/presentation";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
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

/**
 * Where each task goes, kept as long as its `context` is. A change makes new
 * objects only of the tasks it touches, so the others aren't placed again.
 */
const placements = new WeakMap<
  TaskPresentationContext,
  WeakMap<Task, TaskPresentation>
>();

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

  const placed = placements.get(context) ?? new WeakMap();
  placements.set(context, placed);
  for (const task of tasks) {
    const placement = placed.get(task) ?? deriveTaskPresentation(task, context);
    placed.set(task, placement);
    const { inbox, section } = placement;
    if (inbox) {
      sections.inboxTasks.push(task);
    }
    if (section !== null) {
      sections[`${section}Tasks`].push(task);
    }
  }
  sortSection(sections.overdueTasks, byOverdue);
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

  const tasks = options.tasks ?? tasksQuery.data;
  const context = useMemo(
    () => ({ now: nowZdt, targetDate, timeZone, today }),
    [nowZdt, targetDate, timeZone, today]
  );
  const sections = useMemo(
    () => getTaskSections(tasks ?? [], context),
    [tasks, context]
  );

  return { sections, tasksQuery };
}
