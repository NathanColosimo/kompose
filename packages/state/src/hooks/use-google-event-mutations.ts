"use client";

import type {
  CreateEventInput,
  DeleteEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { eventsWithChanges } from "@kompose/google-cal/event-changes";
import type { Event, EventChanges } from "@kompose/google-cal/schema";
import type { QueryClient } from "@tanstack/react-query";
import {
  replaceEqualDeep,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { uuidv7 } from "uuidv7";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import {
  getGoogleEventsByCalendarQueryKey,
  getGoogleEventWindowsQueryKey,
  invalidateGoogleEventQueries,
  isMonthWithEvent,
} from "../google-calendar-query-keys";
import {
  afterEarlierWrites,
  GOOGLE_EVENT_CREATE_KEY,
  GOOGLE_EVENT_WRITE_KEY,
  NeverCreatedError,
} from "../google-event-writes";
import type { HeldSave } from "../held-save";
import { HELD_WRITE_NETWORK_MODE, reportHeldSaveFailure } from "../held-save";
import { eventWithRecurrenceEnd } from "../series-edit";
import { recurringEventMasterQueryKey } from "./use-recurring-event-master";

export interface UpdateGoogleEventInput {
  accountId: string;
  calendarId: string;
  changes: EventChanges;
  eventId: string;
  recurrenceScope?: "this" | "all" | "following";
}

/** An update's variables, with how an editor holds the save. */
export type UpdateGoogleEventVariables = UpdateGoogleEventInput &
  HeldSave & {
    /**
     * False to wait for the server instead of updating the cache first. An
     * editor that holds open on the save needs this: an optimistic move
     * would re-render (or unmount) it mid-save, and the rollback would
     * reset its fields.
     */
    optimistic?: boolean;
  };

/**
 * A create's variables. The event comes with its ID, so it shows under the
 * ID it keeps, and can be changed before Google has it.
 */
export type CreateGoogleEventVariables = CreateEventInput &
  HeldSave & { event: { id: string } };

/** In the form Google takes: lowercase letters to v, and digits. */
export function newGoogleEventId() {
  return uuidv7().replaceAll("-", "");
}

export function useGoogleEventMutations() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();

  const createEvent = useMutation(
    createGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  const updateEvent = useMutation(
    updateGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  const deleteEvent = useMutation(
    deleteGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  return { createEvent, updateEvent, deleteEvent };
}

/**
 * Each cached event list under `queryKey`, through `edit`. A rollback edits
 * only its own event, so what a refetch brought meanwhile stays.
 */
function editCachedEvents(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  edit: (events: Event[]) => Event[]
): void {
  queryClient.setQueriesData<Event[]>({ queryKey }, (cached) =>
    Array.isArray(cached) ? edit(cached) : cached
  );
}

/** A cached list of a calendar's events, with the copy it had of one. */
interface CachedCopy<T = Event> {
  event: T;
  key: readonly unknown[];
}

/**
 * The event's copy in each of its calendar's cached lists that has it: an
 * event over a month's end is in two, maybe fetched at different times.
 */
function cachedCopies(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  eventId: string
): CachedCopy[] {
  return queryClient
    .getQueriesData<Event[]>({ queryKey })
    .flatMap(([key, events]) => {
      const event = Array.isArray(events)
        ? events.find((cached) => cached.id === eventId)
        : undefined;
      return event ? [{ event, key }] : [];
    });
}

/** An event that a save shows in a cached list, with the copy it had there. */
interface ShownCopy extends CachedCopy<Event | undefined> {
  shown: Event;
}

/**
 * Shows events as they are now, each in the cached lists that have it and the
 * cached months it's in, and gives what those had. A write's months are read
 * again one by one: an event moved to another month would be gone while only
 * the one it left is in.
 */
function showEvents(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  changed: Event[]
): ShownCopy[] {
  return queryClient
    .getQueriesData<Event[]>({ queryKey })
    .flatMap(([key, events]) => {
      if (!events) {
        return [];
      }
      const byId = new Map(events.map((event) => [event.id, event]));
      const copies = changed
        .filter((event) => byId.has(event.id) || isMonthWithEvent(key, event))
        .map((shown) => ({ event: byId.get(shown.id), key, shown }));
      if (copies.length > 0) {
        for (const { shown } of copies) {
          byId.set(shown.id, shown);
        }
        queryClient.setQueryData<Event[]>(key, [...byId.values()]);
      }
      return copies;
    });
}

/** Shows an update before the server's copies are in. */
function showUpdate(
  queryClient: QueryClient,
  update: UpdateGoogleEventInput
): ShownCopy[] {
  const { changes, eventId, recurrenceScope = "this" } = update;
  const queryKey = getGoogleEventsByCalendarQueryKey(update);
  const events = queryClient
    .getQueriesData<Event[]>({ queryKey })
    .flatMap(([, list]) => list ?? []);
  const edited = events.find(({ id }) => id === eventId);
  if (!edited) {
    return [];
  }
  // The question about its days has read the series.
  const master = queryClient.getQueryData<Event>(
    recurringEventMasterQueryKey({
      accountId: update.accountId,
      calendarId: update.calendarId,
      recurringEventId: edited.recurringEventId ?? "",
    })
  );
  return showEvents(
    queryClient,
    queryKey,
    eventsWithChanges(events, edited, changes, recurrenceScope, master)
  );
}

/**
 * `events` with `next` for the event `written`, or without it, unless it's
 * changed since.
 */
function replaceUnchanged(events: Event[], written: Event, next?: Event) {
  // `replaceEqualDeep` keeps the cached copy when it's equal.
  return events.flatMap((event) =>
    event.id === written.id && replaceEqualDeep(event, written) === event
      ? (next ?? [])
      : event
  );
}

/**
 * A create: a one-off event shows in the grid at once. Failures use the
 * app's error toast.
 */
export function createGoogleEventMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    mutationKey: GOOGLE_EVENT_CREATE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async ({
      failureMessage: _failureMessage,
      ...variables
    }: CreateGoogleEventVariables) =>
      orpc.googleCal.events.create({
        ...variables,
        event: eventWithRecurrenceEnd(variables.event),
      }),
    onMutate: async (variables: CreateGoogleEventVariables) => {
      if (variables.event.recurrence?.length) {
        return;
      }

      await queryClient.cancelQueries({
        queryKey: getGoogleEventsByCalendarQueryKey(variables),
      });
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => [...events, variables.event]
      );
    },
    onSuccess: (created: Event, variables: CreateGoogleEventVariables) => {
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => replaceUnchanged(events, variables.event, created)
      );
    },
    onError: (err: Error, variables: CreateGoogleEventVariables) => {
      reportHeldSaveFailure(notifyError, err, variables);
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => events.filter((event) => event.id !== variables.event.id)
      );
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      variables: CreateGoogleEventVariables
    ) => {
      invalidateGoogleEventQueries(queryClient, [
        { accountId: variables.accountId, calendarId: variables.calendarId },
      ]);
    },
  };
}

/**
 * An update: unless the editor holds the save (`optimistic: false`), the
 * event changes in the cached lists at once, with the days of its series the
 * save is for. On failure each list's old copy comes back where the edit
 * still shows. Failures use the app's error toast.
 */
export function updateGoogleEventMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async (variables: UpdateGoogleEventVariables) => {
      await afterEarlierWrites(queryClient, variables);
      return await orpc.googleCal.events.update({
        accountId: variables.accountId,
        calendarId: variables.calendarId,
        eventId: variables.eventId,
        changes: variables.changes,
        scope: variables.recurrenceScope ?? "this",
      });
    },
    onMutate: async (variables: UpdateGoogleEventVariables) => {
      if (variables.optimistic === false) {
        return [];
      }
      await queryClient.cancelQueries({
        queryKey: getGoogleEventsByCalendarQueryKey(variables),
      });
      return showUpdate(queryClient, variables);
    },
    onError: (
      err: Error,
      variables: UpdateGoogleEventVariables,
      copies: ShownCopy[] | undefined
    ) => {
      if (err instanceof NeverCreatedError) {
        return;
      }
      reportHeldSaveFailure(notifyError, err, variables);
      // Each list gets its own old copy back, and only where the edit
      // still shows: a newer copy a refetch brought stays.
      for (const { event: old, key, shown } of copies ?? []) {
        queryClient.setQueryData<Event[]>(
          key,
          (events) => events && replaceUnchanged(events, shown, old)
        );
      }
    },
    onSuccess: (saved: Event, variables: UpdateGoogleEventVariables) => {
      if (variables.optimistic !== false) {
        return;
      }
      // Of a series the server gives only its first day.
      if (variables.recurrenceScope && variables.recurrenceScope !== "this") {
        showUpdate(queryClient, variables);
      } else {
        const queryKey = getGoogleEventsByCalendarQueryKey(variables);
        showEvents(queryClient, queryKey, [saved]);
      }
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      variables: UpdateGoogleEventVariables
    ) => {
      invalidateGoogleEventQueries(queryClient, [
        { accountId: variables.accountId, calendarId: variables.calendarId },
      ]);
    },
  };
}

/**
 * A delete: the event leaves the cached lists at once and, on failure,
 * comes back to those it left (only it: what a refetch brought meanwhile
 * stays). Failures use the app's error toast.
 */
export function deleteGoogleEventMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async (variables: DeleteEventInput & HeldSave) => {
      const { failureMessage: _failureMessage, ...input } = variables;
      await afterEarlierWrites(queryClient, variables);
      return await orpc.googleCal.events.delete(input);
    },
    onMutate: async (variables: DeleteEventInput & HeldSave) => {
      const queryKey = getGoogleEventsByCalendarQueryKey(variables);
      await queryClient.cancelQueries({ queryKey });

      // The lists it leaves, each with its copy, to put back on failure.
      const removedFrom = cachedCopies(
        queryClient,
        queryKey,
        variables.eventId
      );
      editCachedEvents(queryClient, queryKey, (events) =>
        events.filter((event) => event.id !== variables.eventId)
      );

      return { removedFrom };
    },
    onError: (
      err: Error,
      variables: DeleteEventInput & HeldSave,
      context: { removedFrom: CachedCopy[] } | undefined
    ) => {
      if (err instanceof NeverCreatedError) {
        return;
      }
      reportHeldSaveFailure(notifyError, err, variables);
      // Back in each list it left, unless a refetch already brought it;
      // the refetch after then orders it.
      for (const { event: removed, key } of context?.removedFrom ?? []) {
        queryClient.setQueryData<Event[]>(key, (events) =>
          Array.isArray(events) &&
          !events.some((event) => event.id === removed.id)
            ? [...events, removed]
            : events
        );
      }
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      variables: DeleteEventInput & HeldSave
    ) => {
      invalidateGoogleEventQueries(queryClient, [
        { accountId: variables.accountId, calendarId: variables.calendarId },
      ]);
    },
  };
}
