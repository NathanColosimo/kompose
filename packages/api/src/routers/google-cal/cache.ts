import {
  CalendarSchema,
  ColorsSchema,
  EventSchema,
} from "@kompose/google-cal/schema";
import { Context, Effect, Layer, Option } from "effect";
import type { z } from "zod";
import type { LinkedAccount } from "../../lib/linked-account";
import { redisJsonCache as cache } from "../../lib/redis-cache";

const KEY_PREFIX = "gcal";

/** The TTL backstops webhook invalidation. See documents/caching.md. */
const TTL_SECONDS = 24 * 60 * 60;

// accountId is the owned local account row ID, checked before cache access.
// Relinking creates a new row and therefore fresh cache keys.

function calendarsKey(userId: string, accountId: string): string {
  return `${KEY_PREFIX}:cals:${userId}:${accountId}`;
}

function calendarSingleKeyPrefix(userId: string, accountId: string): string {
  return `${KEY_PREFIX}:cal:${userId}:${accountId}:`;
}

function eventsListKeyPrefix(
  userId: string,
  accountId: string,
  calendarId: string
): string {
  return `${KEY_PREFIX}:events:${userId}:${accountId}:${calendarId}:`;
}

function eventSingleKey(
  userId: string,
  accountId: string,
  calendarId: string,
  eventId: string
): string {
  return `${eventSingleKeyPrefix(userId, accountId, calendarId)}${eventId}`;
}

function eventSingleKeyPrefix(
  userId: string,
  accountId: string,
  calendarId: string
): string {
  return `${KEY_PREFIX}:event:${userId}:${accountId}:${calendarId}:`;
}

export class GoogleCalendarCacheService extends Context.Service<GoogleCalendarCacheService>()(
  "GoogleCalendarCacheService",
  {
    make: Effect.sync(() => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- The service's methods below are built on it
      const readThrough =
        <A>(
          resource: string,
          schema: z.ZodType<A>,
          key: string,
          attributes: Record<string, string>
        ) =>
        <E>(load: Effect.Effect<A, E>) =>
          Effect.gen(function* () {
            const get = `getCached${resource}`;
            const cached = yield* Effect.withSpan(
              cache.get(get, key, schema),
              `GoogleCalendarCacheService.${get}`,
              { attributes }
            );
            if (Option.isSome(cached)) {
              return cached.value;
            }

            const value = yield* load;
            const set = `setCached${resource}`;
            yield* Effect.withSpan(
              cache.set(set, key, value, TTL_SECONDS),
              `GoogleCalendarCacheService.${set}`,
              { attributes }
            );
            return value;
          });

      const calendars = ({ userId, id: accountId }: LinkedAccount) =>
        readThrough(
          "Calendars",
          CalendarSchema.array(),
          calendarsKey(userId, accountId),
          { accountId }
        );

      const calendar = (
        { userId, id: accountId }: LinkedAccount,
        calendarId: string
      ) =>
        readThrough(
          "Calendar",
          CalendarSchema,
          `${calendarSingleKeyPrefix(userId, accountId)}${calendarId}`,
          { accountId, calendarId }
        );

      const colors = ({ userId, id: accountId }: LinkedAccount) =>
        readThrough(
          "Colors",
          ColorsSchema,
          `${KEY_PREFIX}:colors:${userId}:${accountId}`,
          { accountId }
        );

      const events = (
        { userId, id: accountId }: LinkedAccount,
        calendarId: string,
        timeMin: string,
        timeMax: string
      ) =>
        readThrough(
          "Events",
          EventSchema.array(),
          `${eventsListKeyPrefix(userId, accountId, calendarId)}${timeMin}:${timeMax}`,
          { accountId, calendarId }
        );

      const event = (
        { userId, id: accountId }: LinkedAccount,
        calendarId: string,
        eventId: string
      ) =>
        readThrough(
          "Event",
          EventSchema,
          eventSingleKey(userId, accountId, calendarId, eventId),
          { accountId, calendarId, eventId }
        );

      /**
       * Webhooks don't identify the changed calendar, so clear the list and singles.
       */
      const invalidateCalendars = Effect.fn(
        "GoogleCalendarCacheService.invalidateCalendars"
      )(function* (userId: string, accountId: string) {
        yield* Effect.annotateCurrentSpan("accountId", accountId);
        yield* cache.remove("invalidateCalendars", {
          keys: [calendarsKey(userId, accountId)],
          prefixes: [calendarSingleKeyPrefix(userId, accountId)],
        });
      });

      /**
       * Webhooks don't identify the changed event, so clear lists and singles.
       */
      const invalidateAllEvents = Effect.fn(
        "GoogleCalendarCacheService.invalidateAllEvents"
      )(function* (userId: string, accountId: string, calendarId: string) {
        yield* Effect.annotateCurrentSpan("accountId", accountId);
        yield* Effect.annotateCurrentSpan("calendarId", calendarId);
        yield* cache.remove("invalidateAllEvents", {
          prefixes: [
            eventsListKeyPrefix(userId, accountId, calendarId),
            eventSingleKeyPrefix(userId, accountId, calendarId),
          ],
        });
      });

      /**
       * Local mutations can retain unrelated single-event entries.
       */
      const invalidateEventLists = Effect.fn(
        "GoogleCalendarCacheService.invalidateEventLists"
      )(function* (userId: string, accountId: string, calendarId: string) {
        yield* Effect.annotateCurrentSpan("accountId", accountId);
        yield* Effect.annotateCurrentSpan("calendarId", calendarId);
        yield* cache.remove("invalidateEventLists", {
          prefixes: [eventsListKeyPrefix(userId, accountId, calendarId)],
        });
      });

      const invalidateEvent = Effect.fn(
        "GoogleCalendarCacheService.invalidateEvent"
      )(function* (
        userId: string,
        accountId: string,
        calendarId: string,
        eventId: string
      ) {
        yield* Effect.annotateCurrentSpan("accountId", accountId);
        yield* Effect.annotateCurrentSpan("calendarId", calendarId);
        yield* Effect.annotateCurrentSpan("eventId", eventId);
        yield* cache.remove("invalidateEvent", {
          keys: [eventSingleKey(userId, accountId, calendarId, eventId)],
        });
      });

      return {
        calendar,
        calendars,
        colors,
        event,
        events,
        invalidateAllEvents,
        invalidateCalendars,
        invalidateEvent,
        invalidateEventLists,
      };
    }),
  }
) {
  static readonly layer = Layer.effect(this, this.make);
}
