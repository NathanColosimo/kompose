"use client";

import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { googleColorsQuery } from "../atoms/google-colors";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "../atoms/google-data";
import { googleCalendarsQuery } from "../atoms/google-data";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
import { useStateConfig } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { getGoogleEventsQueryKey } from "../google-calendar-query-keys";

/**
 * Fetch Google events for each selected calendar in each of `windows`
 * (month windows, from `monthWindows`), one query per calendar and month.
 * With the calendars of their accounts, which have the events' colors.
 */
export function useGoogleEvents({
  visibleCalendars,
  windows,
}: {
  visibleCalendars: CalendarIdentifier[];
  windows: GoogleEventsWindow[];
}) {
  const { orpc } = useStateConfig();

  // Read here with the events. `googleCalendarsDataAtom` hears of an answer a
  // moment after the cache has it, and a calendar drawn in between had its
  // events in gray.
  const accountIds = useMemo(
    () => [...new Set(visibleCalendars.map(({ accountId }) => accountId))],
    [visibleCalendars]
  );
  const { calendars, unlistedAccountIds } = useQueries({
    combine: useCallback(
      (lists: UseQueryResult<CalendarWithSource[]>[]) => ({
        calendars: lists.flatMap(({ data }) => data ?? []),
        // Not `isPending`, which is true again when a list that failed is
        // asked for afresh: events on the screen would go away.
        unlistedAccountIds: accountIds.filter(
          (_, index) => !(lists[index]?.isFetched || lists[index]?.failureCount)
        ),
      }),
      [accountIds]
    ),
    queries: accountIds.map((accountId) =>
      googleCalendarsQuery(orpc, accountId)
    ),
  });

  // Asked for by the first event drawn, the colors that single events can
  // have came after it, and the event changed color.
  useQueries({
    queries: accountIds.map((accountId) => ({
      ...googleColorsQuery(orpc, accountId),
      notifyOnChangeProps: [],
    })),
  });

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
    (queries: UseQueryResult<GoogleEvent[]>[]) => ({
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
      isLoading: queries.some((query) => query.isLoading),
    }),
    [sources]
  );

  const { byQuery, isLoading } = useQueries({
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
      if (unlistedAccountIds.includes(accountId)) {
        continue;
      }
      for (const event of listed ?? []) {
        byId.set(`${accountId}:${calendarId}:${event.id}`, {
          accountId,
          calendarId,
          event,
        });
      }
    }
    return [...byId.values()];
  }, [byQuery, unlistedAccountIds]);
  return {
    calendars,
    events,
    isLoading: isLoading || unlistedAccountIds.length > 0,
  };
}
