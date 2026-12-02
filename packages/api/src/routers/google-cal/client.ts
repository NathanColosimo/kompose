import { makeGoogleCalendarService } from "@kompose/google-cal/client";
import { Effect, Option } from "effect";
import type { LinkedAccount } from "../../lib/linked-account";
import { getLinkedAccessToken } from "../../lib/linked-account";
import { GoogleCalendarCacheService } from "./cache";

export const getGoogleCalendar = Effect.fn("getGoogleCalendar")(function* (
  link: LinkedAccount
) {
  const accessToken = yield* getLinkedAccessToken(link);
  return makeGoogleCalendarService(accessToken);
});

// Cached reads: answer from the cache, and only on a miss fetch a token, ask
// Google and store the answer. See documents/caching.md.

export const readCalendars = Effect.fn("GoogleCal.readCalendars")(function* (
  link: LinkedAccount
) {
  const cache = yield* GoogleCalendarCacheService;
  const cached = yield* cache.getCachedCalendars(link.userId, link.id);
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const calendars = yield* google.listCalendars();
  yield* cache.setCachedCalendars(link.userId, link.id, calendars);
  return calendars;
});

export const readColors = Effect.fn("GoogleCal.readColors")(function* (
  link: LinkedAccount
) {
  const cache = yield* GoogleCalendarCacheService;
  const cached = yield* cache.getCachedColors(link.userId, link.id);
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const colors = yield* google.listColors();
  yield* cache.setCachedColors(link.userId, link.id, colors);
  return colors;
});

export const readEvents = Effect.fn("GoogleCal.readEvents")(function* (
  link: LinkedAccount,
  {
    calendarId,
    timeMax,
    timeMin,
  }: { calendarId: string; timeMax: string; timeMin: string }
) {
  const cache = yield* GoogleCalendarCacheService;
  const cached = yield* cache.getCachedEvents(
    link.userId,
    link.id,
    calendarId,
    timeMin,
    timeMax
  );
  if (Option.isSome(cached)) {
    return cached.value;
  }

  const google = yield* getGoogleCalendar(link);
  const events = yield* google.listEvents(calendarId, timeMin, timeMax);
  yield* cache.setCachedEvents(
    link.userId,
    link.id,
    calendarId,
    timeMin,
    timeMax,
    events
  );
  return events;
});
