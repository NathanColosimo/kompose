import { makeGoogleCalendarService } from "@kompose/google-cal/client";
import { isOthersMeeting } from "@kompose/google-cal/event-guests";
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

const publishCalendarChange = (link: LinkedAccount, calendarId: string) =>
  publishToUser(link.userId, {
    payload: { accountId: link.accountId, calendarId },
    type: "google-calendar",
  });

const refreshCalendars = (
  cache: typeof GoogleCalendarCacheService.Service,
  link: LinkedAccount,
  calendarId: string
) =>
  cache
    .invalidateCalendars(link.userId, link.id)
    .pipe(Effect.andThen(publishCalendarChange(link, calendarId)));

export const createCalendar = Effect.fnUntraced(function* (
  userId: string,
  input: Input["calendars"]["create"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const cache = yield* GoogleCalendarCacheService;
  const google = yield* getGoogleCalendar(link);

  const calendar = yield* google.createCalendar(input.calendar);

  yield* refreshCalendars(cache, link, calendar.id);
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

  yield* publishCalendarChange(link, input.calendarId);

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

  yield* refreshCalendars(cache, link, input.calendarId);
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
  return yield* google.createEvent(input.calendarId, input.event).pipe(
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

const prepareEventEdit = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["delete" | "move" | "update"]
) {
  const link = yield* getGoogleAccount(userId, input.accountId);
  const google = yield* getGoogleCalendar(link);
  const currentEvent = yield* google.getEvent(input.calendarId, input.eventId);
  const blockedReason = getGoogleEventEditBlockReason(currentEvent);
  if (blockedReason) {
    return yield* new NonEditableGoogleEventError({
      eventId: currentEvent.id,
      eventType: currentEvent.eventType,
      message: blockedReason,
    });
  }

  const calendarIds: [string, ...string[]] = [input.calendarId];
  if ("destinationCalendarId" in input) {
    calendarIds.push(input.destinationCalendarId);
  }
  const afterWrite = Effect.ensuring(
    invalidateGoogleCalendarEvents({
      linkedAccountId: link.id,
      accountId: link.accountId,
      calendarIds,
      recurringEventId: currentEvent.recurringEventId,
      eventId: input.eventId,
      userId,
    })
  );
  return { google, currentEvent, afterWrite };
});

export const deleteEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["delete"]
) {
  const { google, currentEvent, afterWrite } = yield* prepareEventEdit(
    userId,
    input
  );

  yield* google
    .deleteEvent(input.calendarId, input.eventId, input.scope, currentEvent)
    .pipe(afterWrite);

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
  const { google, currentEvent, afterWrite } = yield* prepareEventEdit(
    userId,
    input
  );

  return yield* google
    .moveEvent(
      input.calendarId,
      input.eventId,
      input.destinationCalendarId,
      input.scope,
      currentEvent
    )
    .pipe(afterWrite);
});

export const updateEvent = Effect.fnUntraced(function* (
  userId: string,
  input: Input["events"]["update"]
) {
  const { google, currentEvent, afterWrite } = yield* prepareEventEdit(
    userId,
    input
  );
  // An app older than this rule still offers it. The new series would be the
  // user's, with all the guests of the old one on it, even if this occurrence
  // comes without them.
  let checkedMaster: Event | undefined;
  if (input.scope === "following" && !currentEvent.organizer?.self) {
    const guestMeeting = isOthersMeeting(currentEvent);
    if (!guestMeeting) {
      checkedMaster = yield* google.getMasterRecurrence(
        input.calendarId,
        currentEvent
      );
    }
    if (guestMeeting || isOthersMeeting(checkedMaster)) {
      return yield* new NonEditableGoogleEventError({
        eventId: currentEvent.id,
        message: "Only the organizer can change this and the following events.",
      });
    }
  }

  const event = yield* google
    .updateEvent(
      input.calendarId,
      input.eventId,
      input.event,
      input.scope,
      currentEvent,
      checkedMaster
    )
    .pipe(afterWrite);

  return event;
});
