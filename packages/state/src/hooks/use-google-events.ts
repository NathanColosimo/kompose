"use client";

import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { GoogleEventWithSource } from "../atoms/google-data";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
import { useStateConfig } from "../config";
import { hasFailedToLoad } from "../failed-queries";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { getGoogleEventsQueryKey } from "../google-calendar-query-keys";

/**
 * Fetch Google events for each selected calendar in each of `windows`
 * (month windows, from `monthWindows`), one query per calendar and month.
 */
export function useGoogleEvents({
  visibleCalendars,
  windows,
}: {
  visibleCalendars: CalendarIdentifier[];
  windows: GoogleEventsWindow[];
}) {
  const { orpc } = useStateConfig();

  const sources = useMemo(
    () =>
      visibleCalendars.flatMap((calendar) =>
        windows.map((window) => ({ calendar, window }))
      ),
    [visibleCalendars, windows]
  );

  // Keyed by query: TanStack Query merges a combined result into the last
  // one by position, so in a list a month added in front left every event a
  // new copy, and every day of the calendar was drawn again. Keyed, each
  // query's events keep their identity, and the result stays the same object
  // while nothing changed.
  const combine = useCallback(
    (queries: UseQueryResult<GoogleEvent[]>[]) => {
      const monthsWhere = (
        test: (inMonth: UseQueryResult<GoogleEvent[]>[]) => boolean
      ) =>
        windows
          .map(({ timeMin }) => timeMin)
          .filter((month) =>
            test(
              queries.filter(
                (_query, index) => sources[index]?.window.timeMin === month
              )
            )
          );
      return {
        byQuery: Object.fromEntries(
          sources.map(({ calendar, window }, index) => [
            getGoogleEventsQueryKey(calendar, window).join("\u0000"),
            {
              accountId: calendar.accountId,
              calendarId: calendar.calendarId,
              events: queries[index]?.data,
            },
          ])
        ),
        failedMonths: monthsWhere(
          (inMonth) => inMonth.length > 0 && inMonth.every(hasFailedToLoad)
        ),
        isLoading: queries.some((query) => query.isLoading),
        loadingMonths: monthsWhere((inMonth) =>
          inMonth.some(
            (query) => query.data === undefined && !hasFailedToLoad(query)
          )
        ),
      };
    },
    [sources, windows]
  );

  const { byQuery, failedMonths, isLoading, loadingMonths } = useQueries({
    combine,
    queries: sources.map(({ calendar, window }) => ({
      queryFn: async () =>
        await orpc.googleCal.events.list({
          accountId: calendar.accountId,
          calendarId: calendar.calendarId,
          params: {
            timeMax: window.timeMax,
            timeMin: window.timeMin,
          },
        }),
      queryKey: getGoogleEventsQueryKey(calendar, window),
      staleTime: 60_000,
    })),
  });

  const events = useMemo(() => {
    // An event that crosses a month boundary is in both months' results.
    const byId = new Map<string, GoogleEventWithSource>();
    for (const { accountId, calendarId, events: listed } of Object.values(
      byQuery
    )) {
      for (const event of listed ?? []) {
        byId.set(`${accountId}:${calendarId}:${event.id}`, {
          accountId,
          calendarId,
          event,
        });
      }
    }
    return [...byId.values()];
  }, [byQuery]);
  return {
    events,
    /** The start of each month that none of the calendars could load. */
    failedMonths,
    isLoading,
    /** Each month that waits for one or more of them. */
    loadingMonths,
  };
}
