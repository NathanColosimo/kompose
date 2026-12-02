"use client";

import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { atom, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import type { GoogleEventWithSource } from "../atoms/google-data";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
import { getStateConfig } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { getGoogleEventsQueryKey } from "../google-calendar-query-keys";

interface EventsRequest {
  calendar: CalendarIdentifier;
  reject: (error: unknown) => void;
  resolve: (events: GoogleEvent[]) => void;
}

/**
 * Loads one calendar's events in one window. The loads that start together
 * for the same window (a month opening, a refetch of every calendar) share
 * one request, and each still succeeds or fails by itself.
 */
function createGoogleEventsLoader(orpc: AppRouterClient) {
  const pending = new Map<string, EventsRequest[]>();

  async function send(window: GoogleEventsWindow, requests: EventsRequest[]) {
    try {
      const results = await orpc.googleCal.events.list({
        calendars: requests.map(({ calendar }) => ({
          accountId: calendar.accountId,
          calendarId: calendar.calendarId,
        })),
        timeMax: window.timeMax,
        timeMin: window.timeMin,
      });
      requests.forEach(({ reject, resolve }, index) => {
        const result = results[index];
        if (result?.status === "loaded") {
          resolve(result.events);
        } else {
          reject(
            result
              ? new ORPCError(result.error.code, {
                  message: result.error.message,
                })
              : new Error("The server returned no result for this calendar.")
          );
        }
      });
    } catch (error) {
      for (const request of requests) {
        request.reject(error);
      }
    }
  }

  return (calendar: CalendarIdentifier, window: GoogleEventsWindow) =>
    new Promise<GoogleEvent[]>((resolve, reject) => {
      const key = `${window.timeMin}/${window.timeMax}`;
      let requests = pending.get(key);
      if (!requests) {
        const started: EventsRequest[] = [];
        requests = started;
        pending.set(key, started);
        // Queries that start together call their query functions in one
        // synchronous pass, so they have all joined by the next microtask.
        queueMicrotask(() => {
          pending.delete(key);
          send(window, started);
        });
      }
      requests.push({ calendar, reject, resolve });
    });
}

const googleEventsLoaderAtom = atom((get) =>
  createGoogleEventsLoader(getStateConfig(get).orpc)
);

/**
 * Fetch Google events for each selected calendar in each of `windows` (the
 * month windows from `eventWindowsAtom`). Each calendar and month is its own
 * query, and a month's queries load in one request.
 */
export function useGoogleEvents({
  visibleCalendars,
  windows,
}: {
  visibleCalendars: CalendarIdentifier[];
  windows: GoogleEventsWindow[];
}) {
  const loadEvents = useAtomValue(googleEventsLoaderAtom);

  const sources = useMemo(
    () =>
      visibleCalendars.flatMap((calendar) =>
        windows.map((window) => ({ calendar, window }))
      ),
    [visibleCalendars, windows]
  );

  // Structural sharing keeps the events array stable when data is unchanged,
  // avoiding unnecessary calendar layout work on refetch.
  const combine = useCallback(
    (queries: UseQueryResult<GoogleEvent[]>[]) => {
      // An event that crosses a month boundary is in both months' results.
      const events = new Map<string, GoogleEventWithSource>();
      queries.forEach((query, index) => {
        const source = sources[index];
        if (!(source && query.data)) {
          return;
        }
        const { accountId, calendarId } = source.calendar;
        for (const event of query.data) {
          events.set(`${accountId}:${calendarId}:${event.id}`, {
            accountId,
            calendarId,
            event,
          });
        }
      });
      return {
        events: [...events.values()],
        isFetching: queries.some((query) => query.isFetching),
        isLoading: queries.some((query) => query.isLoading),
      };
    },
    [sources]
  );

  return useQueries({
    combine,
    queries: sources.map(({ calendar, window }) => ({
      queryFn: () => loadEvents(calendar, window),
      queryKey: getGoogleEventsQueryKey(calendar, window),
      staleTime: 60_000,
    })),
  });
}
