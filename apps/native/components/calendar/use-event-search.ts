import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { GoogleEventWithSource } from "@kompose/state/atoms/google-data";
import {
  googleCalendarsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { getGoogleEventsByCalendarQueryKey } from "@kompose/state/google-calendar-query-keys";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { searchRows } from "./event-search";

/** The request waits this long after a keystroke, and is dropped by the next one. */
const TYPING_PAUSE_MS = 250;
/** Events are searched this many months before and after this month. */
const MONTHS_SEARCHED = 12;

/** Resolves after the typing pause; rejects when `signal` aborts first. */
function typingPause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, TYPING_PAUSE_MS);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

/** Nothing found, as one list so a blank search changes nothing. */
const NO_EVENTS: GoogleEventWithSource[] = [];

/**
 * The events on the shown calendars whose title, place or notes contain
 * `query`, from a year before this month to a year after, as rows. The
 * server filters each calendar's events (`events.list`'s `query`). A
 * request goes out once typing has paused, and the rows of the last
 * search stay while the next one loads. Blank text finds nothing.
 */
export function useEventSearch(query: string, today: Temporal.PlainDate) {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const monthKey = today.toPlainYearMonth().toString();
  // The same window all month, which the server caches the events of.
  const params = useMemo(() => {
    const month = Temporal.PlainYearMonth.from(monthKey);
    const instant = (months: number) =>
      startOfDayZoned(month.add({ months }).toPlainDate({ day: 1 }), timeZone)
        .toInstant()
        .toString();
    return {
      timeMax: instant(MONTHS_SEARCHED + 1),
      timeMin: instant(-MONTHS_SEARCHED),
    };
  }, [monthKey, timeZone]);

  // The same function while the calendars are, so the events stay the same
  // list between answers and the rows aren't built again on each render.
  const combine = useCallback(
    (queries: UseQueryResult<GoogleEvent[]>[]) => ({
      error: queries.find((result) => result.error)?.error ?? null,
      events: queries.flatMap((result, index) => {
        const calendar = visibleCalendars[index];
        return calendar && result.data
          ? result.data.map((event) => ({ ...calendar, event }))
          : [];
      }),
      /** Every calendar has answered this search. */
      isAnswered: queries.every((result) => result.data !== undefined),
      refetch: () => {
        for (const result of queries) {
          result.refetch();
        }
      },
    }),
    [visibleCalendars]
  );
  const found = useQueries({
    combine,
    queries: visibleCalendars.map((calendar) => ({
      enabled: query !== "",
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        // The next keystroke replaces this query, which aborts it.
        await typingPause(signal);
        return orpc.googleCal.events.list(
          { ...calendar, params: { ...params, query } },
          { signal }
        );
      },
      // Under the calendar's events key, so an edit, a sync and signing
      // out reach these lists as they reach the grid's.
      queryKey: [
        ...getGoogleEventsByCalendarQueryKey(calendar),
        "search",
        params.timeMin,
        params.timeMax,
        query,
      ],
    })),
  });

  // The events of the last search every calendar answered. Each search has
  // its own queries, so there is no previous data for the library to keep.
  const [answered, setAnswered] = useState(NO_EVENTS);
  let events = NO_EVENTS;
  if (query !== "") {
    events = found.isAnswered ? found.events : answered;
  }
  if (events !== answered) {
    setAnswered(events);
  }

  const todayKey = today.toString();
  const rows = useMemo(
    () =>
      searchRows({
        calendars,
        events,
        timeZone,
        today: Temporal.PlainDate.from(todayKey),
      }),
    [calendars, events, timeZone, todayKey]
  );
  return {
    error: found.error,
    /** Waiting for an answer, which the typing pause is part of. */
    isSearching: query !== "" && !found.isAnswered && !found.error,
    refetch: found.refetch,
    rows,
  };
}
