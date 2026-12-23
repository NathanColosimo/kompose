import type { Task } from "@kompose/api/routers/task/contract";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import { workoutsAtom } from "@kompose/state/atoms/day-data";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import {
  googleCalendarsDataAtom,
  googleCalendarsFailedAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import type { ItemsByDay } from "@kompose/state/day-items";
import {
  googleEventsByDay,
  tasksByDay,
  workoutSegmentsByDay,
} from "@kompose/state/day-items";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import type { GoogleEventsWindow } from "@kompose/state/google-calendar-query-keys";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { Temporal } from "temporal-polyfill";

export interface MissingItems {
  /** What of them couldn't be loaded, in words. */
  events: string | null;
  /** Something hasn't come in yet. */
  isLoading: boolean;
  /** They couldn't be loaded. */
  tasks: boolean;
}

/** One calendar by its name, so a broken one can be found and hidden. */
function someEvents(
  failed: CalendarIdentifier[],
  calendars: CalendarWithSource[]
) {
  const [first] = failed;
  if (!first) {
    return null;
  }
  const isFirst = (accountId: string, calendarId: string) =>
    accountId === first.accountId && calendarId === first.calendarId;
  const only = failed.every((one) => isFirst(one.accountId, one.calendarId))
    ? calendars.find((one) => isFirst(one.accountId, one.calendar.id))
    : undefined;
  return only?.calendar.summary ?? "some of your events";
}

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
 *
 * `missing` says what the days on screen look free without: `visibleDays`,
 * or all of `windows`.
 */
export function useDayItems(
  windows: GoogleEventsWindow[],
  visibleDays?: Temporal.PlainDate[]
): {
  items: ItemsByDay;
  missing: MissingItems;
} {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const workouts = useAtomValue(workoutsAtom);
  const tasksQuery = useTasksQuery();
  const calendarsFailed = useAtomValue(googleCalendarsFailedAtom);
  const calendarsLoading = useAtomValue(googleCalendarsLoadingAtom);
  const { events, unloaded } = useGoogleEvents({ visibleCalendars, windows });
  const tasks = useMemo(() => {
    const first = visibleDays?.[0];
    const last = visibleDays?.at(-1);
    const all = tasksQuery.data ?? [];
    return tasksByDay(
      first && last
        ? all.filter((task) => mayTouchDays(task, first, last))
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
  const first = visibleDays?.[0];
  const last = visibleDays?.at(-1);
  const shown = first && last ? monthWindows(first, last, timeZone) : windows;
  const waitedFor = unloaded.filter(({ month }) =>
    shown.some(({ timeMin }) => timeMin === month)
  );
  const failed = waitedFor.filter(({ hasFailed }) => hasFailed);
  // A saved choice of calendars loads their events without the list.
  const hasCalendars = visibleCalendars.length > 0;
  const haveAllFailed = hasCalendars
    ? failed.length === visibleCalendars.length * shown.length
    : calendarsFailed;
  return {
    items,
    missing: {
      events: haveAllFailed ? "your events" : someEvents(failed, calendars),
      isLoading:
        tasksQuery.isPending ||
        (hasCalendars ? waitedFor.length > failed.length : calendarsLoading),
      tasks: hasFailedToLoad(tasksQuery),
    },
  };
}
