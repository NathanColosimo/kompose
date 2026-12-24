import type { Task } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { workoutsAtom } from "@kompose/state/atoms/day-data";
import {
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type { ItemsByDay } from "@kompose/state/day-items";
import {
  googleEventsByDay,
  tasksByDay,
  workoutSegmentsByDay,
} from "@kompose/state/day-items";
import type { GoogleEventsWindow } from "@kompose/state/google-calendar-query-keys";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";

// Avoid expanding the whole task history into zoned segments on every page
// of the hours grid. Allow an extra day for a clock change during a task.
function mayTouchDays(
  task: Task,
  first: Temporal.PlainDate,
  last: Temporal.PlainDate
) {
  const { startDate, startTime, durationMinutes } = task;
  if (
    !(startDate && startTime) ||
    Temporal.PlainDate.compare(startDate, last) > 0
  ) {
    return false;
  }
  const minutes = startTime.hour * 60 + startTime.minute + durationMinutes;
  const days = Math.floor(minutes / (24 * 60)) + 1;
  return Temporal.PlainDate.compare(startDate.add({ days }), first) >= 0;
}

/**
 * Everything on each day of `windows`: the
 * visible calendars' events, dated tasks, and workouts. Workouts come from
 * the day data, which covers the selected date's month and a week either
 * side, not `windows`.
 */
export function useDayItems(
  windows: GoogleEventsWindow[],
  visibleDays?: Temporal.PlainDate[]
): {
  /** Some of them haven't come in yet. */
  isLoading: boolean;
  items: ItemsByDay;
} {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const workouts = useAtomValue(workoutsAtom);
  const tasksQuery = useTasksQuery();
  const calendarsLoading = useAtomValue(googleCalendarsLoadingAtom);
  const { events, isLoading } = useGoogleEvents({ visibleCalendars, windows });
  const tasks = useMemo(() => {
    const first = visibleDays?.[0];
    const last = visibleDays?.at(-1);
    const all = tasksQuery.data ?? [];
    return tasksByDay(
      first && last
        ? all.filter(
            (task) => !task.startTime || mayTouchDays(task, first, last)
          )
        : all,
      timeZone
    );
  }, [tasksQuery.data, timeZone, visibleDays]);
  const items = useMemo(() => {
    const { allDay, timed } = googleEventsByDay(events, calendars, timeZone);
    return {
      allDay,
      allDayTasks: tasks.allDay,
      tasks: tasks.timed,
      timed,
      workouts: workoutSegmentsByDay(workouts, timeZone),
    };
  }, [calendars, events, tasks, timeZone, workouts]);
  return {
    isLoading:
      tasksQuery.isPending ||
      // A saved choice of calendars loads their events without the list.
      (visibleCalendars.length > 0 ? isLoading : calendarsLoading),
    items,
  };
}
