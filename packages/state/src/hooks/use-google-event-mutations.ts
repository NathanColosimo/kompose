"use client";

import type {
  CreateEventInput,
  DeleteEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { sanitizeEventPayload } from "@kompose/google-cal/recurrence-utils";
import type { Event } from "@kompose/google-cal/schema";
import type { QueryClient } from "@tanstack/react-query";
import {
  replaceEqualDeep,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { timezoneAtom, todayPlainDateAtom } from "../atoms/current-date";
import { offerUndoStepAtom, withdrawUndoStepAtom } from "../atoms/undo";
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
} from "../google-event-writes";
import type { HeldSave } from "../held-save";
import { HELD_WRITE_NETWORK_MODE, reportHeldSaveFailure } from "../held-save";
import { describeEventDrag, isEventAt, undoFailure } from "../undo";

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
  const store = useStore();
  const { orpc, notifyError, undoNotice } = useStateConfig();

  const createEvent = useMutation(
    createGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  const updateEvent = useMutation(
    updateGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  const deleteEvent = useMutation(
    deleteGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  // A mutation is a new object on every render; its functions are not, and
  // the phone's blocks are drawn again when what saves a drag changes.
  const { mutateAsync: updateAndWait } = updateEvent;

  /** Saves a move or a new length from a drag, and offers Undo for one event. */
  const saveEventDrag = (update: UpdateGoogleEventVariables) => {
    const cached = () => newestCachedEvent(queryClient, update);
    const before = cached();
    const id = uuidv7();
    let isSaved = true;
    let isUndone = false;
    const save = updateAndWait({ ...update, failureMessage: null }).catch(
      (error) => {
        const isNeverCreated = error instanceof NeverCreatedError;
        // Google can have it, with only its answer to us or to the server lost.
        // The undo decides, and says so if it fails too.
        if (isUndone && !isNeverCreated) {
          return;
        }
        isSaved = false;
        store.set(withdrawUndoStepAtom, id);
        // The create has said that it failed.
        if (!isNeverCreated) {
          reportHeldSaveFailure(notifyError, error, update);
        }
        throw error;
      }
    );
    // Not every caller waits for it.
    save.catch(() => undefined);
    if (before && (update.recurrenceScope ?? "this") === "this") {
      const step = {
        ...describeEventDrag(
          before,
          update.event,
          store.get(todayPlainDateAtom),
          store.get(timezoneAtom)
        ),
        id,
        undo: () => {
          const event = cached();
          if (event && isEventAt(event, before)) {
            // An undo whose answer was lost has already moved it back.
            undoNotice?.show({ message: `Undone: ${step.message}` });
          } else if (event && isEventAt(event, update.event)) {
            const { end, start } = before;
            isUndone = true;
            undoNotice?.show({ message: `Undone: ${step.message}` });
            updateAndWait({
              ...update,
              event: { ...event, end, start },
              failureMessage: null,
            }).catch((error) => {
              if (isSaved) {
                store.set(offerUndoStepAtom, {
                  ...step,
                  ...undoFailure(step, error),
                });
              }
            });
          } else {
            notifyError?.(
              new Error(
                `“${update.event.summary || "(No title)"}” has changed since, so it stays as it is.`
              )
            );
          }
          store.set(withdrawUndoStepAtom, id);
        },
      };
      store.set(offerUndoStepAtom, step);
    }
    return save;
  };

  return { createEvent, updateEvent, deleteEvent, saveEventDrag };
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

/**
 * The event as it is now. A list that's off screen, like a closed search's,
 * isn't read again when the calendar changes, so its copy can be old.
 */
function newestCachedEvent(
  queryClient: QueryClient,
  { eventId, ...calendar }: UpdateGoogleEventInput
): Event | undefined {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: getGoogleEventsByCalendarQueryKey(calendar) })
    .sort(
      (a, b) =>
        Number(b.isActive()) - Number(a.isActive()) ||
        b.state.dataUpdatedAt - a.state.dataUpdatedAt
    )
    .flatMap(({ state }) => (state.data as Event[] | undefined) ?? [])
    .find(({ id }) => id === eventId);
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
