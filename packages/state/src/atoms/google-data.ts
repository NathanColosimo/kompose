import type {
  Calendar,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";
import { keepPreviousData, replaceEqualDeep } from "@tanstack/react-query";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";
import { hasFailedToLoad } from "../failed-queries";
import { getGoogleCalendarsQueryKey } from "../google-calendar-query-keys";
import { pluginConnectionsQueryAtom } from "./plugin-connections";
import type { CalendarIdentifier } from "./visible-calendars";
import {
  isCalendarVisible,
  toggleCalendarSelection,
  visibleCalendarsAtom,
  visibleCalendarsHydratedAtom,
} from "./visible-calendars";

/**
 * A linked Google account. `accountId` is Google's ID for it, which every
 * calendar request, query key and saved calendar choice uses, not the
 * connection's Better Auth account row.
 */
export interface GoogleAccount {
  accountId: string;
  email: string;
  name: string;
}

/**
 * The user's Google accounts, from the connections Settings also reads. A
 * connection that needs reconnecting stays listed: its calendars load until
 * their cache runs out, and then say to reconnect it in Settings.
 *
 * Connections are read again whenever a plugin syncs, which changes only
 * their `syncedAt`. The same accounts keep the same array, so the calendar
 * doesn't recompute.
 */
export const googleAccountsDataAtom = selectAtom(
  pluginConnectionsQueryAtom,
  ({ data = [] }, previous?: GoogleAccount[]) =>
    replaceEqualDeep(
      previous,
      data.flatMap(({ email, name, pluginId, providerAccountId }) =>
        pluginId === "google-calendar" && providerAccountId !== null
          ? [{ accountId: providerAccountId, email, name }]
          : []
      )
    )
);

/**
 * Whether the Google accounts are known. Unlike the query itself, it doesn't
 * change while the connections are read again, or when that read fails: the
 * accounts read before still stand.
 */
export const googleAccountsLoadedAtom = atom(
  (get) => get(pluginConnectionsQueryAtom).data !== undefined
);

/**
 * The Google accounts whose calendars to load, by Google's ID. Until the
 * connections answer, these are the accounts of the saved calendar choice, so
 * their calendars load alongside the connections and not after them. Their
 * events already load that way (`resolvedVisibleCalendarIdsAtom`).
 */
const calendarAccountIdsAtom = atom((get) =>
  get(googleAccountsLoadedAtom)
    ? get(googleAccountsDataAtom).map((account) => account.accountId)
    : [
        ...new Set(
          (get(visibleCalendarsAtom) ?? []).map(
            (calendar) => calendar.accountId
          )
        ),
      ]
);

export interface CalendarWithSource {
  accountId: string;
  calendar: Calendar;
}

const googleCalendarsAtomFamily = atomFamily((accountId: string) =>
  atomWithQuery<CalendarWithSource[]>((get) => {
    const { orpc } = getStateConfig(get);

    return {
      placeholderData: keepPreviousData,
      queryFn: async () => {
        const calendars = await orpc.googleCal.calendars.list({
          accountId,
        });

        return calendars.map((calendar) => ({
          accountId,
          calendar: {
            ...calendar,
            // `summary` is the owner's title, even if the user renamed it.
            summary: calendar.summaryOverride || calendar.summary,
          },
        }));
      },
      queryKey: getGoogleCalendarsQueryKey(accountId),
      staleTime: 5 * 60 * 1000,
    };
  })
);

export const googleCalendarsDataAtom = atom<CalendarWithSource[]>((get) =>
  get(calendarAccountIdsAtom).flatMap(
    (accountId) => get(googleCalendarsAtomFamily(accountId)).data ?? []
  )
);

/**
 * True until the user's connections, each Google account's calendars, and
 * the saved calendar choice have loaded once.
 */
export const googleCalendarsLoadingAtom = atom((get) => {
  if (
    !get(visibleCalendarsHydratedAtom) ||
    get(pluginConnectionsQueryAtom).isPending
  ) {
    return true;
  }
  return get(calendarAccountIdsAtom).some(
    (accountId) => get(googleCalendarsAtomFamily(accountId)).isPending
  );
});

export const resolvedVisibleCalendarIdsAtom = atom<CalendarIdentifier[]>(
  (get) => {
    const hydrated = get(visibleCalendarsHydratedAtom);
    if (!hydrated) {
      return [];
    }

    const calendars = get(googleCalendarsDataAtom);
    const allCalendarIds = calendars.map((calendar) => ({
      accountId: calendar.accountId,
      calendarId: calendar.calendar.id,
    }));

    const stored = get(visibleCalendarsAtom);
    if (stored === null) {
      return allCalendarIds;
    }

    // Drop a saved calendar whose account is gone, or whose account's list
    // loaded without it. A list that hasn't loaded or failed drops nothing.
    const accountIds = new Set(get(calendarAccountIdsAtom));
    return stored.filter(({ accountId, calendarId }) => {
      if (!accountIds.has(accountId)) {
        return false;
      }
      const query = get(googleCalendarsAtomFamily(accountId));
      return (
        !query.isSuccess ||
        query.data.some(({ calendar }) => calendar.id === calendarId)
      );
    });
  }
);

/** Whether there are no calendars to list because they couldn't load. */
export const googleCalendarsFailedAtom = atom(
  (get) =>
    get(googleCalendarsDataAtom).length === 0 &&
    (hasFailedToLoad(get(pluginConnectionsQueryAtom)) ||
      get(calendarAccountIdsAtom).some((accountId) =>
        hasFailedToLoad(get(googleCalendarsAtomFamily(accountId)))
      ))
);

/** Whether no Google account loads anything until one is reconnected in Settings. */
export const googleNeedsReconnectAtom = atom((get) => {
  const accounts = (get(pluginConnectionsQueryAtom).data ?? []).filter(
    ({ pluginId }) => pluginId === "google-calendar"
  );
  return (
    accounts.length > 0 &&
    accounts.every(({ status }) => status === "needs-reauth")
  );
});

export const calendarSelectionAtom = atom(
  (get) => {
    // A failed list keeps its saved IDs for events. Count only checked rows.
    const visible = get(resolvedVisibleCalendarIdsAtom);
    const calendars = get(googleCalendarsDataAtom).map(
      ({ accountId, calendar }) => ({
        calendar,
        identifier: { accountId, calendarId: calendar.id },
        shown: isCalendarVisible(visible, accountId, calendar.id),
      })
    );
    const visibleCount = calendars.filter(({ shown }) => shown).length;
    const isLoading = get(googleCalendarsLoadingAtom);
    let emptyText = "Connect a Google calendar in Settings";
    if (get(googleCalendarsFailedAtom)) {
      emptyText = get(googleNeedsReconnectAtom)
        ? "Reconnect Google in Settings"
        : "Couldn't load your calendars";
    } else if (isLoading) {
      emptyText = "Loading calendars…";
    }
    return {
      accounts: get(googleAccountsDataAtom),
      allShown: visibleCount === calendars.length,
      calendarsOf: (accountId: string) =>
        calendars.filter(
          ({ identifier }) => identifier.accountId === accountId
        ),
      emptyText,
      hasCalendars: calendars.length > 0,
      isLoading,
      totalCount: calendars.length,
      visibleCount,
    };
  },
  (get, set, target: CalendarIdentifier | "all") => {
    const { allShown, isLoading } = get(calendarSelectionAtom);
    // The first toggle saves all other calendars. Wait for late lists so
    // their calendars aren't hidden when they arrive.
    if (isLoading) {
      return;
    }
    if (target === "all") {
      set(visibleCalendarsAtom, allShown ? [] : null);
      return;
    }
    const saved =
      get(visibleCalendarsAtom) ?? get(resolvedVisibleCalendarIdsAtom);
    set(visibleCalendarsAtom, toggleCalendarSelection(saved, target));
  }
);

export interface GoogleEventWithSource {
  accountId: string;
  calendarId: string;
  event: GoogleEvent;
}
