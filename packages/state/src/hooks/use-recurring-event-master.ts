"use client";

import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useStateConfig } from "../config";
import {
  getGoogleEventMastersByCalendarQueryKey,
  getGoogleEventWindowsQueryKey,
} from "../google-calendar-query-keys";

function recurringEventMasterQueryKey(params: {
  accountId: string;
  calendarId: string;
  recurringEventId: string;
}) {
  return [
    ...getGoogleEventMastersByCalendarQueryKey(params),
    params.recurringEventId,
  ] as const;
}

const moment = ({ date, dateTime }: GoogleEvent["start"]) =>
  Date.parse(dateTime ?? date ?? "");

const plannedMoment = ({ originalStartTime, start }: GoogleEvent) =>
  moment(originalStartTime ?? start);

/** Whether an occurrence has a text or a time of its own. */
function isChangedAlone(event: GoogleEvent, series: GoogleEvent): boolean {
  const texts = ["colorId", "description", "location", "summary"] as const;
  const length = ({ end, start }: GoogleEvent) => moment(end) - moment(start);
  return (
    texts.some((text) => event[text] !== series[text]) ||
    moment(event.start) !== plannedMoment(event) ||
    length(event) !== length(series)
  );
}

export function useRecurringEventMaster(params: {
  accountId: string;
  calendarId: string;
  event: GoogleEvent | null;
  enabled?: boolean;
}) {
  const { orpc } = useStateConfig();

  const shouldFetchByDefault =
    params.event !== null &&
    !params.event.recurrence?.length &&
    Boolean(params.event.recurringEventId);

  const recurringEventId = params.event?.recurringEventId;

  const enabled =
    params.event !== null &&
    Boolean(recurringEventId) &&
    (params.enabled ?? shouldFetchByDefault);

  const queryKey = enabled
    ? recurringEventMasterQueryKey({
        accountId: params.accountId,
        calendarId: params.calendarId,
        recurringEventId: recurringEventId ?? "",
      })
    : ([
        ...getGoogleEventMastersByCalendarQueryKey(params),
        params.event?.id ?? "no-event",
        "disabled",
      ] as const);

  const query = useQuery({
    enabled,
    queryFn: () => {
      if (!recurringEventId) {
        throw new Error("Recurring master query is disabled");
      }
      return orpc.googleCal.events.get({
        accountId: params.accountId,
        calendarId: params.calendarId,
        eventId: recurringEventId,
      });
    },
    // The editors show a failed load beside Repeat, with a retry.
    queryKey,
    staleTime: 5 * 60 * 1000,
  });
  const queryClient = useQueryClient();
  const ready = seriesRuleReady(query);
  const { data: series, refetch } = query;
  // The same function every render: the calendar passes what it builds on
  // this to every day it draws.
  const retry = useCallback(() => {
    refetch().catch(() => undefined);
  }, [refetch]);
  const from = params.event ? plannedMoment(params.event) : 0;
  const { accountId, calendarId } = params;
  /**
   * Whether a later occurrence, in the months loaded, was changed on its own: a
   * save from this one on makes a new series, without that. From the first one
   * on it's the whole series, which keeps it. To ask when the save asks, as
   * edits elsewhere don't render this again.
   */
  const laterDaysReset = useCallback(
    () =>
      series !== undefined &&
      from > moment(series.start) &&
      queryClient
        .getQueriesData<GoogleEvent[]>({
          queryKey: getGoogleEventWindowsQueryKey({ accountId, calendarId }),
        })
        .some(([, events]) =>
          events?.some(
            (event) =>
              event.recurringEventId === series.id &&
              plannedMoment(event) > from &&
              isChangedAlone(event, series)
          )
        ),
    [accountId, calendarId, from, queryClient, series]
  );
  // Only the fields callers read: spreading the query would track (and
  // re-render on) every one of its fields.
  return {
    data: series,
    laterDaysReset,
    ruleReady: ready,
    /**
     * An occurrence's series rule that can't be used now (loading, or its
     * load failed): its repeat can't be edited from it.
     */
    ruleUnavailable: enabled && !ready,
    /**
     * The series' rule couldn't be loaded: unavailable, failed, and no
     * fetch running (a retry in flight shows as loading again).
     */
    ruleFailed: enabled && !ready && query.isError && !query.isFetching,
    /** Its fetch waits for the network: it loads once back online. */
    rulePaused: enabled && query.isPaused,
    /** Load the series again (after it failed). */
    retry,
  };
}

/**
 * Whether the series' rule can be used: loaded, and not a stale copy being
 * fetched again or one whose fetch failed (its old rule stays unusable).
 */
export function seriesRuleReady(query: {
  data?: unknown;
  isFetching: boolean;
  isPaused?: boolean;
  isRefetchError: boolean;
  isStale: boolean;
}): boolean {
  return (
    Boolean(query.data) &&
    !(query.isStale && (query.isFetching || query.isPaused)) &&
    !query.isRefetchError
  );
}
