"use client";

import type {
  CreateEventInput,
  DeleteEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { sanitizeEventPayload } from "@kompose/google-cal/recurrence-utils";
import type { Event } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import type { QueryClient } from "@tanstack/react-query";
import {
  replaceEqualDeep,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import {
  getGoogleEventsByCalendarQueryKey,
  getGoogleEventWindowsQueryKey,
  invalidateGoogleEventQueries,
} from "../google-calendar-query-keys";
import {
  parseGoogleEventRecurrenceRule,
  recurrenceEndDay,
  recurrenceUntilValue,
} from "../google-event-recurrence";
import {
  afterEarlierWrites,
  GOOGLE_EVENT_CREATE_KEY,
  GOOGLE_EVENT_WRITE_KEY,
  NeverCreatedError,
  newestCreate,
} from "../google-event-writes";
import type { HeldSave } from "../held-save";
import { HELD_WRITE_NETWORK_MODE, reportHeldSaveFailure } from "../held-save";

/**
 * Extended update input that includes the full Event for client-side sanitization.
 */
export interface UpdateGoogleEventInput {
  accountId: string;
  calendarId: string;
  event: Event;
  eventId: string;
  recurrenceScope?: "this" | "all" | "following";
}

/** An update's variables, with how an editor holds the save. */
export type UpdateGoogleEventVariables = UpdateGoogleEventInput &
  HeldSave & {
    /** It moves there once this is saved. */
    destinationCalendarId?: string;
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
  HeldSave & {
    event: { id: string };
    /**
     * Says a failure in place of the app's notice. `newest` adds it again,
     * with what was changed in it since.
     */
    onFail?: (
      error: Error,
      newest: CreateGoogleEventVariables,
      isChanged: boolean
    ) => void;
  };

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

/** Each cached list of a calendar's events that has the event, with its copy. */
interface CachedCopy {
  event: Event;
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

/** `events` with `next` for the event `written`, unless it's changed since. */
function replaceUnchanged(events: Event[], written: Event, next: Event) {
  // `replaceEqualDeep` keeps the cached copy when it's equal.
  return events.map((event) =>
    event.id === written.id && replaceEqualDeep(event, written) === event
      ? next
      : event
  );
}

/** All-day toggles change UNTIL's date form along with the event's start. */
function eventWithRecurrenceEnd<T extends Pick<Event, "recurrence" | "start">>(
  event: T
): T {
  if (!(event.recurrence && event.start)) {
    return event;
  }
  const allDay = Boolean(event.start.date);
  const timeZone = event.start.timeZone ?? Temporal.Now.timeZoneId();
  return {
    ...event,
    recurrence: event.recurrence.map((rule) => {
      const { end } = parseGoogleEventRecurrenceRule(rule);
      if (end.type !== "until" || (end.date.length === 8) === allDay) {
        return rule;
      }
      const day = recurrenceEndDay(end.date, timeZone);
      return day
        ? rule.replace(
            `UNTIL=${end.date}`,
            `UNTIL=${recurrenceUntilValue(day, allDay, timeZone)}`
          )
        : rule;
    }),
  };
}

/**
 * How soon an add has to lose its answer to be sent again. iOS can suspend
 * the app for hours in between, and the event be changed elsewhere since.
 */
const SEND_AGAIN_WITHIN_MS = 10_000;

/**
 * A create: a one-off event shows in the grid at once. Failures use the
 * app's error toast.
 */
export function createGoogleEventMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    // Its page can be open for hours, and shows that it isn't saved.
    gcTime: Number.POSITIVE_INFINITY,
    mutationKey: GOOGLE_EVENT_CREATE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async ({
      failureMessage: _failureMessage,
      onFail: _onFail,
      ...variables
    }: CreateGoogleEventVariables) => {
      const tries = queryClient
        .getMutationCache()
        .findAll({ mutationKey: GOOGLE_EVENT_CREATE_KEY })
        .map(({ state }) => state.variables as CreateGoogleEventVariables)
        .filter(({ event }) => event.id === variables.event.id)
        .map(({ event }) => eventWithRecurrenceEnd(event));
      const create = () =>
        orpc.googleCal.events.create({
          ...variables,
          event: eventWithRecurrenceEnd(variables.event),
          // The last of them is this one.
          earlierTries: tries.slice(0, -1),
        });
      const sentAt = Date.now();
      try {
        return await create();
      } catch (error) {
        if (
          error instanceof ORPCError ||
          Date.now() - sentAt > SEND_AGAIN_WITHIN_MS
        ) {
          throw error;
        }
        // No answer, so Google may have made it. Under the same ID it stays
        // one event, and it shows all the while. Not through `retry`, which
        // waits for as long as the tab isn't focused.
        return await create();
      }
    },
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
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => events.filter((event) => event.id !== variables.event.id)
      );
      const newest = newestCreate(queryClient, variables);
      if (!newest) {
        // Deleted since, so it's no news.
        return;
      }
      if (variables.onFail) {
        variables.onFail(err, newest, newest !== variables);
      } else {
        reportHeldSaveFailure(notifyError, err, variables);
      }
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
 * An update: for one occurrence, unless the editor holds the save
 * (`optimistic: false`), the event changes in the cached lists at once,
 * and on failure each list's old copy comes back where the edit still
 * shows. Failures use the app's error toast.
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
        event: eventWithRecurrenceEnd(sanitizeEventPayload(variables.event)),
        scope: variables.recurrenceScope ?? "this",
      });
    },
    onMutate: async (variables: UpdateGoogleEventVariables) => {
      // Only one occurrence, saved without holding, changes the cache
      // first; anything else has nothing to put back on failure (putting a
      // snapshot back would undo what a refetch brought meanwhile).
      if (
        variables.optimistic === false ||
        (variables.recurrenceScope ?? "this") !== "this"
      ) {
        return { previous: [] };
      }
      const queryKey = getGoogleEventsByCalendarQueryKey(variables);
      await queryClient.cancelQueries({ queryKey });

      const previous = cachedCopies(queryClient, queryKey, variables.eventId);
      editCachedEvents(queryClient, queryKey, (events) =>
        events.map((event) =>
          event.id === variables.eventId ? variables.event : event
        )
      );

      return { previous };
    },
    onError: (
      err: Error,
      variables: UpdateGoogleEventVariables,
      context: { previous: CachedCopy[] } | undefined
    ) => {
      if (err instanceof NeverCreatedError) {
        return;
      }
      reportHeldSaveFailure(notifyError, err, variables);
      // Each list gets its own old copy back, and only where the edit
      // still shows: a newer copy a refetch brought stays.
      for (const { event: old, key } of context?.previous ?? []) {
        queryClient.setQueryData<Event[]>(
          key,
          (events) => events && replaceUnchanged(events, variables.event, old)
        );
      }
    },
    onSuccess: (saved: Event, variables: UpdateGoogleEventVariables) => {
      // A held save shows the server's copy as soon as it's in; other
      // scopes change more events, so the refetch below brings them.
      if (
        variables.optimistic !== false ||
        (variables.recurrenceScope ?? "this") !== "this"
      ) {
        return;
      }
      const queryKey = getGoogleEventsByCalendarQueryKey(variables);
      editCachedEvents(queryClient, queryKey, (events) =>
        events.map((event) => (event.id === saved.id ? saved : event))
      );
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
      // Sent even if the create failed, as only its answer may have been lost.
      const failed = await afterEarlierWrites(queryClient, variables).catch(
        (error: Error) => error
      );
      try {
        return await orpc.googleCal.events.delete(input);
      } catch (error) {
        if (failed) {
          // Google refusing it is news only if it did make the event.
          await orpc.googleCal.events.get(input).catch(() => {
            throw failed;
          });
        }
        throw error;
      }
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
