import { makeGoogleCalendarService } from "@kompose/google-cal/client";
import type { Event } from "@kompose/google-cal/schema";
import { getGoogleEventEditBlockReason } from "@kompose/google-cal/schema";
import type { InferContractRouterInputs } from "@orpc/contract";
import { Effect } from "effect";
import type { LinkedAccount } from "../../lib/linked-account";
import {
  getLinkedAccessToken,
  getLinkedAccount,
} from "../../lib/linked-account";
import { publishToUser } from "../../realtime/sync";
import { GoogleCalendarCacheService } from "./cache";
import type { googleCalContract } from "./contract";
import { NonEditableGoogleEventError } from "./errors";
import { invalidateGoogleCalendarEvents } from "./refresh";

/** Each procedure's input, by its path in the contract. */
type Input = InferContractRouterInputs<typeof googleCalContract>;

const getGoogleAccount = (userId: string, accountId: string) =>
  getLinkedAccount({ accountId, providerId: "google", userId });

const getGoogleCalendar = Effect.fn("getGoogleCalendar")(function* (
  link: LinkedAccount
) {
  const accessToken = yield* getLinkedAccessToken(link);
  return makeGoogleCalendarService(accessToken);
});

function includesSearchText(value: string | undefined, query: string): boolean {
  return value?.toLowerCase().includes(query) ?? false;
}

function filterEventsBySearch(events: Event[], query: string) {
  return events.filter(
    (event) =>
      includesSearchText(event.summary, query) ||
      includesSearchText(event.description, query) ||
      includesSearchText(event.location, query)
  );
}

const ensureGoogleEventEditable = (event: {
  id: string;
  description?: string;
  eventType?: string;
  locked?: boolean;
}) => {
  const blockedReason = getGoogleEventEditBlockReason(event);
  if (!blockedReason) {
    return Effect.void;
  }

  return Effect.fail(
    new NonEditableGoogleEventError({
      eventId: event.id,
      eventType: event.eventType,
      message: blockedReason,
    })
  );
};

export const createCalendar = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["create"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;
  const google = yield* getGoogleCalendar(link);

  const calendar = yield* google.createCalendar(input.calendar);

  yield* cache.invalidateCalendars(userId, link.id);

  yield* publishToUser(userId, {
    payload: { accountId: input.accountId, calendarId: calendar.id },
    type: "google-calendar",
  });

  return calendar;
});

export const deleteCalendar = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["delete"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;
  const google = yield* getGoogleCalendar(link);

  yield* google.deleteCalendar(input.calendarId);

  yield* Effect.all(
    [
      cache.invalidateCalendars(userId, link.id),
      cache.invalidateAllEvents(userId, link.id, input.calendarId),
    ],
    { concurrency: "unbounded", discard: true }
  );

  yield* publishToUser(userId, {
    payload: { accountId: input.accountId, calendarId: input.calendarId },
    type: "google-calendar",
  });

  return null;
});

export const getCalendar = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["get"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;

  return yield* getGoogleCalendar(link).pipe(
    Effect.flatMap((google) => google.getCalendar(input.calendarId)),
    cache.calendar(link, input.calendarId)
  );
});

export const listCalendars = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["list"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;

  return yield* getGoogleCalendar(link).pipe(
    Effect.flatMap((google) => google.listCalendars()),
    cache.calendars(link)
  );
});

export const updateCalendar = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["update"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;
  const google = yield* getGoogleCalendar(link);

  const calendar = yield* google.updateCalendar(
    input.calendarId,
    input.calendar
  );

  yield* cache.invalidateCalendars(userId, link.id);

  yield* publishToUser(userId, {
    payload: { accountId: input.accountId, calendarId: input.calendarId },
    type: "google-calendar",
  });

  return calendar;
});

export const listColors = Effect.fnUntraced(function* (
  userId: string,
  input: Input["colors"]["list"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;

  return yield* getGoogleCalendar(link).pipe(
    Effect.flatMap((google) => google.listColors()),
    cache.colors(link)
  );
});

export const createEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["create"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  return yield* google
    .createEvent(input.calendarId, input.event, input.sendUpdates)
    .pipe(
      Effect.ensuring(
        invalidateGoogleCalendarEvents({
          linkedAccountId: link.id,
          accountId: input.accountId,
          calendarIds: [input.calendarId],
          userId,
        })
      )
    );
});

export const deleteEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["delete"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  const currentEvent = yield* google.getEvent(input.calendarId, input.eventId);
  yield* ensureGoogleEventEditable(currentEvent);

  yield* google
    .deleteEvent(
      input.calendarId,
      input.eventId,
      input.scope,
      currentEvent,
      input.sendUpdates
    )
    .pipe(
      Effect.ensuring(
        invalidateGoogleCalendarEvents({
          linkedAccountId: link.id,
          accountId: input.accountId,
          calendarIds: [input.calendarId],
          recurringEventId: currentEvent.recurringEventId,
          eventId: input.eventId,
          userId,
        })
      )
    );

  return null;
});

export const getEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["get"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;

  return yield* getGoogleCalendar(link).pipe(
    Effect.flatMap((google) =>
      google.getEvent(input.calendarId, input.eventId)
    ),
    cache.event(link, input.calendarId, input.eventId)
  );
});

export const listEvents = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["list"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;
  const { timeMin, timeMax, query } = input.params;

  const events = yield* getGoogleCalendar(link).pipe(
    Effect.flatMap((google) =>
      google.listEvents(input.calendarId, timeMin, timeMax)
    ),
    cache.events(link, input.calendarId, timeMin, timeMax)
  );
  return query ? filterEventsBySearch(events, query.toLowerCase()) : events;
});

export const moveEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["move"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  const currentEvent = yield* google.getEvent(input.calendarId, input.eventId);
  yield* ensureGoogleEventEditable(currentEvent);

  const event = yield* google
    .moveEvent(
      input.calendarId,
      input.eventId,
      input.destinationCalendarId,
      input.scope,
      currentEvent,
      input.sendUpdates
    )
    .pipe(
      Effect.ensuring(
        invalidateGoogleCalendarEvents({
          linkedAccountId: link.id,
          accountId: input.accountId,
          calendarIds: [input.calendarId, input.destinationCalendarId],
          recurringEventId: currentEvent.recurringEventId,
          eventId: input.eventId,
          userId,
        })
      )
    );

  return event;
});

export const respondToEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["respond"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  const event = yield* google.getEvent(input.calendarId, input.eventId);

  return yield* google
    .respondToEvent(input.calendarId, event, input.response, input.scope)
    .pipe(
      Effect.ensuring(
        invalidateGoogleCalendarEvents({
          linkedAccountId: link.id,
          accountId: input.accountId,
          calendarIds: [input.calendarId],
          recurringEventId: event.recurringEventId,
          eventId: input.eventId,
          userId,
        })
      )
    );
});

export const updateEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["update"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  const currentEvent = yield* google.getEvent(input.calendarId, input.eventId);
  yield* ensureGoogleEventEditable(currentEvent);

  const event = yield* google
    .updateEvent(
      input.calendarId,
      input.eventId,
      input.event,
      input.scope,
      currentEvent,
      input.guests
    )
    .pipe(
      Effect.ensuring(
        invalidateGoogleCalendarEvents({
          linkedAccountId: link.id,
          accountId: input.accountId,
          calendarIds: [input.calendarId],
          recurringEventId: currentEvent.recurringEventId,
          eventId: input.eventId,
          userId,
        })
      )
    );

  return event;
});
