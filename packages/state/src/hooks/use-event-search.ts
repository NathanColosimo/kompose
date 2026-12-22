import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { timezoneAtom } from "../atoms/current-date";
import type { GoogleEventWithSource } from "../atoms/google-data";
import {
  googleCalendarsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "../atoms/google-data";
import { useStateConfig } from "../config";
import type { ItemsByDay } from "../day-items";
import { comingRows, matchesOf, searchRows } from "../event-search";
import { getGoogleEventsByCalendarQueryKey } from "../google-calendar-query-keys";
import { startOfDayZoned } from "../temporal-utils";

const TYPING_PAUSE_MS = 250;
/** Events are searched this many months before and after this month. */
const MONTHS_SEARCHED = 12;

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
 * The matches are from what the calendars answered, or the last answer while
 * they haven't, and from the coming days in `loaded`, which the device has
 * anyway. The error is the caller's to show, and `options` are each query's.
 */
export function useEventSearch(
  query: string,
  today: Temporal.PlainDate,
  { allDay, timed }: Pick<ItemsByDay, "allDay" | "timed">,
  options?: { retry: boolean }
) {
  const { orpc } = useStateConfig();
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
      // A calendar whose search failed is answered too, so the others'
      // events still show beside its error.
      isAnswered: queries.every(
        (result) => result.data !== undefined || result.error !== null
      ),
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
      ...options,
      enabled: query !== "",
      meta: { showsOwnError: true },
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

  // From the start of today, as what is over by now is in the answer too, and
  // would push the rows below it down.
  const loaded = useMemo(
    () =>
      comingRows({
        allDay,
        now: startOfDayZoned(today, timeZone),
        timed,
        today,
      }),
    [allDay, timeZone, timed, today]
  );
  const rows = useMemo(
    () =>
      searchRows({
        calendars,
        events: query === "" ? events : matchesOf(events, loaded, query),
        timeZone,
        today,
      }),
    [calendars, events, loaded, query, timeZone, today]
  );
  return {
    error: found.error,
    isSearching: query !== "" && !found.isAnswered && !found.error,
    refetch: found.refetch,
    rows,
  };
}
