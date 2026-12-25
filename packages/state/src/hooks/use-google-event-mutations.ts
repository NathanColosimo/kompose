"use client";

import type {
  CreateEventInput,
  DeleteEventInput,
  RestoreEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { isInvitation, OWN_COPY_ONLY } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { sanitizeEventPayload } from "@kompose/google-cal/recurrence-utils";
import type { Event, RecurrenceScope } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import type { QueryClient } from "@tanstack/react-query";
import {
  notifyManager,
  replaceEqualDeep,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { timezoneAtom, todayPlainDateAtom } from "../atoms/current-date";
import { offerUndoStepAtom, withdrawUndoStepAtom } from "../atoms/undo";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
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
import { RECURRENCE_SCOPE_OPTIONS } from "../recurrence-scope-options";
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

/** A notice's second line. Its end is cut at large text, and the scope was just chosen. */
const noticeDetail = (words: string | undefined, scope: RecurrenceScope) =>
  [words, RECURRENCE_SCOPE_OPTIONS.find(({ value }) => value === scope)?.label]
    .filter(Boolean)
    .join(" · ");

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

  const restoreEvent = useMutation(
    restoreGoogleEventMutationOptions(queryClient, { orpc })
  );

  // A mutation is a new object on every render; its functions are not, and
  // the phone's blocks are drawn again when what saves a drag or deletes an
  // event changes.
  const { mutateAsync: updateAndWait } = updateEvent;
  const { mutateAsync: deleteAndWait } = deleteEvent;
  const { mutateAsync: restoreAndWait } = restoreEvent;

  /**
   * Saves a move or a new length from a drag, and says so: with Undo for one
   * event, and for more of a series once they have moved.
   */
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
    const words =
      before &&
      describeEventDrag(
        before,
        update.event,
        store.get(todayPlainDateAtom),
        store.get(timezoneAtom)
      );
    const scope = update.recurrenceScope ?? "this";
    // Not every caller waits for it.
    save.catch(() => undefined);
    if (words && scope !== "this") {
      const notice = { ...words, detail: noticeDetail(words.detail, scope) };
      save.then(
        () => undoNotice?.show(notice),
        () => undefined
      );
    } else if (before && words) {
      const step = {
        ...words,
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

  /**
   * Deletes an event, and offers Undo. "This and following" is only said: it
   * gives the series an end, and Google doesn't say whether days after it that
   * were changed on their own come back with the rest.
   */
  const deleteEventWithUndo = (
    event: Event,
    input: DeleteEventInput & HeldSave
  ) => {
    const { accountId, calendarId, scope } = input;
    const id = uuidv7();
    const removed = copiesToDelete(queryClient, input);
    const onlyHere = isInvitation(event) ? OWN_COPY_ONLY : undefined;
    const notice = {
      detail: event.recurringEventId ? noticeDetail(onlyHere, scope) : onlyHere,
      message: `Deleted “${eventTitle(event)}”`,
    };
    let isUndone = false;
    const deleted = deleteAndWait({ ...input, failureMessage: null });
    deleted.catch((error) => {
      store.set(withdrawUndoStepAtom, id);
      undoNotice?.hide(notice);
      if (!(isUndone || error instanceof NeverCreatedError)) {
        reportHeldSaveFailure(notifyError, error, input);
      }
    });
    if (scope === "following") {
      undoNotice?.show(notice);
    } else {
      const step = {
        ...notice,
        id,
        undo: () => {
          isUndone = true;
          const undone = { message: `Undone: ${step.message}` };
          undoNotice?.show(undone);
          restoreAndWait({
            accountId,
            calendarId,
            deleted,
            eventId: (scope === "all" && event.recurringEventId) || event.id,
            removed,
          }).catch((error) => {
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

/** Each cached list of a calendar's events that has the event, with its copy. */
interface CachedCopy {
  event: Event;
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

      const previous = cachedCopies(
        queryClient,
        queryKey,
        ({ id }) => id === variables.eventId
      );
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
 * A delete: the event, or its whole series, leaves the cached lists at once
 * and, on failure, comes back to those it left (only it: what a refetch
 * brought meanwhile stays). Failures use the app's error toast.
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
