"use client";

import { ORPCError } from "@orpc/client";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import type { Alert } from "../alerts";
import { alertsOf } from "../alerts";
import {
  monthWindows,
  timezoneAtom,
  todayPlainDateAtom,
} from "../atoms/current-date";
import {
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "../atoms/google-data";
import { TASKS_QUERY_KEY, tasksQueryAtom } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { invalidateGoogleEventQueries } from "../google-calendar-query-keys";
import { refreshQueries } from "../refresh-queries";
import { useGoogleEvents } from "./use-google-events";

/** Google's longest reminder is four weeks before the event. */
const DAYS_AHEAD = 28;

/**
 * The alerts of the tasks, and of the shown calendars' events up to four
 * weeks from today. Null until all are loaded. Whatever the calendar shows,
 * it keeps those events loaded, with the calendar's own queries.
 */
export function useAlerts(): Alert[] | null {
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const isLoadingCalendars = useAtomValue(googleCalendarsLoadingAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const tasks = useAtomValue(tasksQueryAtom).data;
  const windows = useMemo(
    () => monthWindows(today, today.add({ days: DAYS_AHEAD }), timeZone),
    [timeZone, today]
  );
  const { events, isLoading } = useGoogleEvents({ visibleCalendars, windows });
  return useMemo(
    () =>
      tasks && !isLoadingCalendars && !isLoading
        ? alertsOf({ calendars, events, tasks, timeZone })
        : null,
    [calendars, events, isLoading, isLoadingCalendars, tasks, timeZone]
  );
}

/** A late alert is better than a wrong one, but only this much later. */
const ANSWER_WITHIN = 5000;

/**
 * Reads what is due once more before it's told: a window in the background
 * gets no changes, so a meeting may have moved. Leaves out what has, and has
 * the new time loaded. Without an answer, an alert stays as it was. Google
 * still gives an event that was deleted, as a cancelled one.
 */
export function useCheckAlerts() {
  const { orpc } = useStateConfig();
  const queryClient = useQueryClient();
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const timeZone = useAtomValue(timezoneAtom);

  const readAgain = async ({ event: id, itemKey }: Alert) => {
    if (id) {
      const event = await orpc.googleCal.events.get(id, {
        signal: AbortSignal.timeout(ANSWER_WITHIN),
      });
      const { accountId, calendarId } = id;
      const events = [{ accountId, calendarId, event }];
      return alertsOf({ calendars, events, tasks: [], timeZone });
    }
    const task = await orpc.tasks.get(
      { id: itemKey },
      { signal: AbortSignal.timeout(ANSWER_WITHIN) }
    );
    return alertsOf({ calendars, events: [], tasks: [task], timeZone });
  };

  const check = async (alert: Alert) => {
    let current: Alert[];
    try {
      current = await readAgain(alert);
    } catch (error) {
      if (!(error instanceof ORPCError && error.code === "NOT_FOUND")) {
        return alert;
      }
      current = [];
    }
    const same = current.find(
      ({ at, startsAt }) => at === alert.at && startsAt === alert.startsAt
    );
    if (!same) {
      (alert.event
        ? invalidateGoogleEventQueries(queryClient, [alert.event])
        : refreshQueries(queryClient, TASKS_QUERY_KEY)
      ).catch(() => undefined);
    }
    return same;
  };

  return async (due: Alert[]) =>
    (await Promise.all(due.map(check))).filter((alert) => alert !== undefined);
}
