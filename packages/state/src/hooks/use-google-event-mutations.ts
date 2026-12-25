"use client";

import type {
  CreateEventInput,
  DeleteEventInput,
  RestoreEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { withChanges } from "@kompose/google-cal/event-changes";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { Event, EventChanges } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import type { QueryClient } from "@tanstack/react-query";
import {
  notifyManager,
  replaceEqualDeep,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useStore } from "jotai";
import { uuidv7 } from "uuidv7";
import { timezoneAtom, todayPlainDateAtom } from "../atoms/current-date";
import {
  offerUndoOfAddAtom,
  offerUndoStepAtom,
  withdrawUndoStepAtom,
} from "../atoms/undo";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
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
import { RECURRENCE_SCOPE_OPTIONS } from "../recurrence-scope-options";
import { eventWithRecurrenceEnd } from "../series-edit";
import {
  canPutBack,
  changesBack,
  describeEventChange,
  hasStill,
  lastingStep,
  undoFailure,
} from "../undo";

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

export type RestoreGoogleEventVariables = RestoreEventInput & {
  /** The delete it takes back. */
  deleted: Promise<unknown>;
  /** What the delete took off the lists. */
  removed: CachedCopy[];
};

/** In the form Google takes: lowercase letters to v, and digits. */
export function newGoogleEventId() {
  return uuidv7().replaceAll("-", "");
}

export function useGoogleEventMutations() {
  const queryClient = useQueryClient();
  const store = useStore();
  const { orpc, notifyError, undoNotice } = useStateConfig();

  const deleteEvent = useMutation(
    deleteGoogleEventMutationOptions(queryClient, { notifyError, orpc, store })
  );

  const createEvent = useMutation(
    createGoogleEventMutationOptions(queryClient, {
      deleteEvent: deleteEvent.mutate,
      notifyError,
      orpc,
      store,
    })
  );

  const updateEvent = useMutation(
    updateGoogleEventMutationOptions(queryClient, { notifyError, orpc })
  );

  const restoreEvent = useMutation(
    restoreGoogleEventMutationOptions(queryClient, { orpc })
  );

  /** Saves changes, and offers to take them back, or says that they stay. */
  const saveWithUndo = (
    input: UpdateGoogleEventVariables,
    isFromEditor?: boolean
  ) => {
    const { recurrenceScope = "this" } = input;
    const update = { ...input, recurrenceScope };
    const cached = () => newestCachedEvent(queryClient, update);
    const before = cached();
    const id = uuidv7();
    let isSaved = true;
    const save = updateEvent.mutateAsync(
      isFromEditor ? update : { ...update, failureMessage: null }
    );
    save.catch((error) => {
      if (!(isFromEditor || error instanceof NeverCreatedError)) {
        const name = `“${eventTitle(before ?? {})}”`;
        notifyError?.(error, {
          title: `Couldn't save ${name}`,
          tryAgain: () => {
            const event = cached();
            if (before && event && !hasStill(event, before, update.changes)) {
              notifyError(
                new Error(`${name} has changed since, so it stays as it is.`)
              );
            } else {
              saveWithUndo(input);
            }
          },
        });
      }
    });
    const offer = (after: Event) => {
      if (
        !before ||
        recurrenceScope !== "this" ||
        !canPutBack(update.changes) ||
        // Taking back what an editor saved could mail the guests a second time.
        // A drag can slip, and a wrong time for everyone would be worse.
        (isFromEditor && before.attendees?.length)
      ) {
        store.set(offerUndoStepAtom, lastingStep(id, after.summary));
        return;
      }
      const step = {
        ...describeEventChange(
          { after, before, changes: update.changes },
          store.get(todayPlainDateAtom),
          store.get(timezoneAtom)
        ),
        id,
        undo: () => {
          const event = cached();
          if (event?.attendees?.length && !before.attendees?.length) {
            notifyError?.(
              new Error(
                `“${eventTitle(event)}” has guests now, so it stays as it is.`
              )
            );
          } else if (event && hasStill(event, after, update.changes)) {
            undoNotice?.show({ message: `Undone: ${step.message}` });
            updateEvent
              .mutateAsync({
                ...update,
                changes: changesBack(before, update.changes),
                failureMessage: null,
                optimistic: true,
              })
              .catch((error) => {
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
                `“${after.summary || "(No title)"}” has changed since, so it stays as it is.`
              )
            );
          }
          store.set(withdrawUndoStepAtom, id);
        },
      };
      store.set(offerUndoStepAtom, step);
    };
    if (update.optimistic === false) {
      save.then(offer, () => undefined);
    } else {
      if (before) {
        offer(withChanges(before, update.changes));
      }
      save.catch(() => {
        isSaved = false;
        store.set(withdrawUndoStepAtom, id);
      });
    }
    return save;
  };

  /** Saves a move or a new length from a drag, and offers Undo for one event. */
  const saveEventDrag = (update: UpdateGoogleEventInput) =>
    saveWithUndo(update);

  /** Saves an editor's changes. */
  const saveEventEdits = (update: UpdateGoogleEventVariables) =>
    saveWithUndo(update, true);

  /**
   * Deletes an event, and offers Undo. "This and following" stays: it gives
   * the series an end, and Google doesn't say whether days after it that were
   * changed on their own come back with the rest.
   */
  const deleteEventWithUndo = (event: Event, input: DeleteEventInput) => {
    const { accountId, calendarId, scope } = input;
    const id = uuidv7();
    const removed = copiesToDelete(queryClient, input);
    let isUndone = false;
    const deleted = deleteEvent.mutateAsync({ ...input, failureMessage: null });
    deleted.catch((error) => {
      store.set(withdrawUndoStepAtom, id);
      if (!(isUndone || error instanceof NeverCreatedError)) {
        notifyError?.(error, {
          title: `Couldn't delete “${eventTitle(event)}”`,
          tryAgain: () => deleteEventWithUndo(event, input),
        });
      }
    });
    if (scope === "following") {
      store.set(offerUndoStepAtom, lastingStep(id, event.summary, "Deleting"));
    } else {
      const step = {
        detail:
          event.recurringEventId &&
          RECURRENCE_SCOPE_OPTIONS.find(({ value }) => value === scope)?.label,
        id,
        message: `Deleted “${eventTitle(event)}”`,
        undo: () => {
          isUndone = true;
          const undone = { message: `Undone: ${step.message}` };
          undoNotice?.show(undone);
          restoreEvent
            .mutateAsync({
              accountId,
              calendarId,
              deleted,
              eventId: (scope === "all" && event.recurringEventId) || event.id,
              removed,
            })
            .catch((error) => {
              const failure = undoFailure(step, error);
              if (error instanceof NeverCreatedError) {
                undoNotice?.hide(undone);
              } else if (error instanceof ORPCError && error.code === "GONE") {
                undoNotice?.show(failure);
              } else {
                store.set(offerUndoStepAtom, { ...step, ...failure });
              }
            });
          store.set(withdrawUndoStepAtom, id);
        },
      };
      store.set(offerUndoStepAtom, step);
    }
    return deleted;
  };

  return {
    createEvent,
    deleteEvent,
    deleteEventWithUndo,
    saveEventDrag,
    saveEventEdits,
    updateEvent,
  };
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
 * The events' copies in each of the calendar's cached lists that has them: an
 * event over a month's end is in two, maybe fetched at different times.
 */
function cachedCopies(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  isWanted: (event: Event) => boolean
): CachedCopy[] {
  return queryClient
    .getQueriesData<Event[]>({ queryKey })
    .flatMap(([key, events]) =>
      Array.isArray(events)
        ? events.filter(isWanted).map((event) => ({ event, key }))
        : []
    );
}

/** What a delete takes off the lists: of a whole series, each of its days. */
function copiesToDelete(
  queryClient: QueryClient,
  { eventId, scope, ...calendar }: DeleteEventInput
): CachedCopy[] {
  const queryKey = getGoogleEventsByCalendarQueryKey(calendar);
  const copies = cachedCopies(
    queryClient,
    queryKey,
    ({ id }) => id === eventId
  );
  const series = scope === "all" && copies[0]?.event.recurringEventId;
  return series
    ? cachedCopies(
        queryClient,
        queryKey,
        ({ recurringEventId }) => recurringEventId === series
      )
    : copies;
}

function takeOffLists(
  queryClient: QueryClient,
  calendar: CalendarIdentifier,
  copies: CachedCopy[]
) {
  const ids = new Set(copies.map(({ event }) => event.id));
  editCachedEvents(
    queryClient,
    getGoogleEventsByCalendarQueryKey(calendar),
    (events) => events.filter(({ id }) => !ids.has(id))
  );
}

/**
 * Back in each list it left, unless a refetch already brought it; the refetch
 * after then orders it.
 */
function putBackOnLists(queryClient: QueryClient, copies: CachedCopy[]) {
  // One render for all the days of a series.
  notifyManager.batch(() => {
    for (const { event: removed, key } of copies) {
      queryClient.setQueryData<Event[]>(key, (events) =>
        events?.some((event) => event.id === removed.id)
          ? events
          : events && [...events, removed]
      );
    }
  });
}

/**
 * The event as it is now. A list that's off screen, like a closed search's,
 * isn't read again when the calendar changes, so its copy can be old.
 */
function newestCachedEvent(
  queryClient: QueryClient,
  { eventId, ...calendar }: CalendarIdentifier & { eventId: string }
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

/**
 * Shows the event as it is now, in each cached list that has it and each
 * cached month it's in, and gives what those had. A write's months are read
 * again one by one: an event moved to another month would be gone while only
 * the one it left is in.
 */
function showEvent(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  event: Event
): CachedCopy<Event | undefined>[] {
  return queryClient
    .getQueriesData<Event[]>({ queryKey })
    .flatMap(([key, events]) => {
      const old = events?.find((cached) => cached.id === event.id);
      if (!(events && (old || isMonthWithEvent(key, event)))) {
        return [];
      }
      queryClient.setQueryData<Event[]>(
        key,
        old
          ? events.map((cached) => (cached === old ? event : cached))
          : [...events, event]
      );
      return [{ event: old, key }];
    });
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
  {
    deleteEvent,
    notifyError,
    orpc,
    store,
  }: Pick<StateConfig, "notifyError" | "orpc"> & {
    deleteEvent: (variables: DeleteEventInput) => void;
    store: ReturnType<typeof useStore>;
  }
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
      const { attendees, id, recurrence, summary: title } = variables.event;
      const add = { made: variables.event };
      // Before the answer: ⌘Z would go on to a task that was added before.
      if (attendees?.length || recurrence?.length) {
        // The guests were mailed, and a day of a series can have been changed
        // in a month that isn't loaded.
        store.set(offerUndoStepAtom, lastingStep(id, title, "Adding"));
      } else {
        const { accountId, calendarId } = variables;
        const event = { accountId, calendarId, eventId: id };
        store.set(offerUndoOfAddAtom, {
          id,
          isAsAdded: () => {
            const now = newestCachedEvent(queryClient, event);
            if (!now) {
              // No change of it shows in a month that isn't loaded.
              return !queryClient
                .getQueriesData({
                  queryKey: getGoogleEventWindowsQueryKey(event),
                })
                .some(
                  ([key, month]) => month && isMonthWithEvent(key, add.made)
                );
            }
            return (
              !now.attendees?.length &&
              Boolean(now.conferenceData) ===
                Boolean(add.made.conferenceData) &&
              hasStill(now, add.made, {
                colorId: null,
                description: null,
                end: add.made.end,
                location: null,
                start: add.made.start,
                summary: null,
              })
            );
          },
          remove: () => deleteEvent({ ...event, scope: "this" }),
          title,
        });
      }
      if (recurrence?.length) {
        return add;
      }

      await queryClient.cancelQueries({
        queryKey: getGoogleEventsByCalendarQueryKey(variables),
      });
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => [...events, variables.event]
      );
      return add;
    },
    onSuccess: (
      created: Event,
      variables: CreateGoogleEventVariables,
      add: { made: Event }
    ) => {
      add.made = created;
      editCachedEvents(
        queryClient,
        getGoogleEventWindowsQueryKey(variables),
        (events) => replaceUnchanged(events, variables.event, created)
      );
    },
    onError: (err: Error, variables: CreateGoogleEventVariables) => {
      store.set(withdrawUndoStepAtom, variables.event.id);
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
        changes: variables.changes,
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

      const [cached] = cachedCopies(
        queryClient,
        queryKey,
        ({ id }) => id === variables.eventId
      );
      if (!cached) {
        return { previous: [] };
      }
      const shown = withChanges(cached.event, variables.changes);
      return { previous: showEvent(queryClient, queryKey, shown), shown };
    },
    onError: (
      err: Error,
      variables: UpdateGoogleEventVariables,
      context:
        | { previous: CachedCopy<Event | undefined>[]; shown?: Event }
        | undefined
    ) => {
      if (err instanceof NeverCreatedError) {
        return;
      }
      reportHeldSaveFailure(notifyError, err, variables);
      // Each list gets its own old copy back, and only where the edit
      // still shows: a newer copy a refetch brought stays.
      const { previous = [], shown } = context ?? {};
      for (const { event: old, key } of previous) {
        queryClient.setQueryData<Event[]>(
          key,
          (events) => events && shown && replaceUnchanged(events, shown, old)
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
      showEvent(queryClient, queryKey, saved);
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
 * A delete: the event, or its whole series, leaves the cached lists at once
 * and, on failure, comes back to those it left (only it: what a refetch
 * brought meanwhile stays). Failures use the app's error toast.
 */
export function deleteGoogleEventMutationOptions(
  queryClient: QueryClient,
  {
    notifyError,
    orpc,
    store,
  }: Pick<StateConfig, "notifyError" | "orpc"> & {
    store: ReturnType<typeof useStore>;
  }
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
      store.set(withdrawUndoStepAtom, variables.eventId);
      await queryClient.cancelQueries({
        queryKey: getGoogleEventsByCalendarQueryKey(variables),
      });
      const removed = copiesToDelete(queryClient, variables);
      takeOffLists(queryClient, variables, removed);
      return { removed };
    },
    onError: (
      err: Error,
      variables: DeleteEventInput & HeldSave,
      context: { removed: CachedCopy[] } | undefined
    ) => {
      if (err instanceof NeverCreatedError) {
        return;
      }
      reportHeldSaveFailure(notifyError, err, variables);
      putBackOnLists(queryClient, context?.removed ?? []);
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

/**
 * The undo of a delete: the event, or its series, is back in the lists at
 * once, and goes again if Google can't bring it back.
 */
function restoreGoogleEventMutationOptions(
  queryClient: QueryClient,
  { orpc }: Pick<StateConfig, "orpc">
) {
  return {
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async ({
      deleted,
      removed: _removed,
      ...input
    }: RestoreGoogleEventVariables) => {
      // Sent after a failed delete too: Google can have done it all the same,
      // with only its answer lost, as when a phone sleeps.
      await deleted.catch((error) => {
        if (error instanceof NeverCreatedError) {
          throw error;
        }
      });
      await orpc.googleCal.events.restore(input);
    },
    onMutate: async (variables: RestoreGoogleEventVariables) => {
      await queryClient.cancelQueries({
        queryKey: getGoogleEventsByCalendarQueryKey(variables),
      });
      putBackOnLists(queryClient, variables.removed);
    },
    onError: async (_err: Error, variables: RestoreGoogleEventVariables) => {
      // After a failed delete only the next refetch can say.
      const isGone = await variables.deleted.then(
        () => true,
        (error) => error instanceof NeverCreatedError
      );
      if (isGone) {
        takeOffLists(queryClient, variables, variables.removed);
      }
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      { accountId, calendarId }: RestoreGoogleEventVariables
    ) => {
      invalidateGoogleEventQueries(queryClient, [{ accountId, calendarId }]);
    },
  };
}
