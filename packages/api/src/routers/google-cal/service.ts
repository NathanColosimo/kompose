import { makeGoogleCalendarService } from "@kompose/google-cal/client";
import { getGoogleEventEditBlockReason } from "@kompose/google-cal/schema";
import type { InferContractRouterInputs } from "@orpc/contract";
import { Effect, Option } from "effect";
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

function filterEventsBySearch<
  T extends { summary?: string; description?: string; location?: string },
>(events: T[], query: string): T[] {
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

  const cached = yield* cache.getCachedCalendar(
    userId,
    link.id,
    input.calendarId
  );
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const calendar = yield* google.getCalendar(input.calendarId);

  yield* cache.setCachedCalendar(userId, link.id, input.calendarId, calendar);

  return calendar;
});

export const listCalendars = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["list"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;

  const cached = yield* cache.getCachedCalendars(userId, link.id);
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const calendars = yield* google.listCalendars();

  yield* cache.setCachedCalendars(userId, link.id, calendars);

  return calendars;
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

  const cached = yield* cache.getCachedColors(userId, link.id);
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const colors = yield* google.listColors();

  yield* cache.setCachedColors(userId, link.id, colors);

  return colors;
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

  yield* google.deleteEvent(input.calendarId, input.eventId, input.scope).pipe(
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

  const cached = yield* cache.getCachedEvent(
    userId,
    link.id,
    input.calendarId,
    input.eventId
  );
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const event = yield* google.getEvent(input.calendarId, input.eventId);

  yield* cache.setCachedEvent(
    userId,
    link.id,
    input.calendarId,
    input.eventId,
    event
  );

  return event;
});

export const listEvents = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["list"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const searchQuery = input.params.query?.toLowerCase();

  const cache = yield* GoogleCalendarCacheService;

  const cached = yield* cache.getCachedEvents(
    userId,
    link.id,
    input.calendarId,
    input.params.timeMin,
    input.params.timeMax
  );
  if (Option.isSome(cached)) {
    if (!searchQuery) {
      return cached.value;
    }
    return filterEventsBySearch(cached.value, searchQuery);
  }

  const google = yield* getGoogleCalendar(link);
  const events = yield* google.listEvents(
    input.calendarId,
    input.params.timeMin,
    input.params.timeMax
  );

  yield* cache.setCachedEvents(
    userId,
    link.id,
    input.calendarId,
    input.params.timeMin,
    input.params.timeMax,
    events
  );

  if (!searchQuery) {
    return events;
  }
  return filterEventsBySearch(events, searchQuery);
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
      input.scope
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
  const currentEvent = yield* google.getEvent(input.calendarId, input.eventId);
  // An answer for every event goes on the series' own event.
  const answered =
    input.scope === "all" && currentEvent.recurringEventId
      ? yield* google.getMasterRecurrence(input.calendarId, currentEvent)
      : currentEvent;

  return yield* google
    .respondToEvent(input.calendarId, answered, input.response)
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

  return event;
});
