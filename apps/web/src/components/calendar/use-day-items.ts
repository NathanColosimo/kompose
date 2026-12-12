import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { workoutsAtom } from "@kompose/state/atoms/day-data";
import {
  googleCalendarsDataAtom,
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
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import { useMemo } from "react";

/**
 * Everything on each day of `windows` (the agenda's, a month's): the
 * visible calendars' events, dated tasks, and workouts. Workouts come from
 * the day data, which covers the selected date's month and a week either
 * side, not `windows`.
 */
export function useDayItems(windows: GoogleEventsWindow[]): {
  isLoading: boolean;
  items: ItemsByDay;
} {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const workouts = useAtomValue(workoutsAtom);
  const { tasksQuery } = useTasks();
  const { events, isLoading } = useGoogleEvents({ visibleCalendars, windows });
  const items = useMemo(() => {
    const { allDay, timed } = googleEventsByDay(events, calendars, timeZone);
    const tasks = tasksByDay(tasksQuery.data ?? [], timeZone);
    return {
      allDay,
      allDayTasks: tasks.allDay,
      tasks: tasks.timed,
      timed,
      workouts: workoutSegmentsByDay(workouts, timeZone),
    };
  }, [calendars, events, tasksQuery.data, timeZone, workouts]);
  return { isLoading, items };
}
