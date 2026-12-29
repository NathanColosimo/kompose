import { beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Effect, Exit, Option } from "effect";
import type { LinkedAccount } from "../../lib/linked-account";
import { createTestUser } from "../user-fixture.test";

// An in-memory Redis behind the real cache and realtime code, so the test
// checks what a write leaves cached and who hears about it.
const store = new Map<string, string>();
/** What the realtime code published: a channel and its sync event. */
const published: {
  channel: string;
  message: unknown;
}[] = [];
const fakeRedis = {
  del: (...keys: string[]) =>
    Promise.resolve(keys.filter((key) => store.delete(key)).length),
  get: (key: string) => Promise.resolve(store.get(key) ?? null),
  publish: (channel: string, message: string) => {
    published.push({ channel, message: JSON.parse(message) });
    return Promise.resolve(1);
  },
  scan: (_cursor: string, _match: string, pattern: string) =>
    Promise.resolve([
      "0",
      [...store.keys()].filter((key) => key.startsWith(pattern.slice(0, -1))),
    ]),
  set: (key: string, value: string) => {
    store.set(key, value);
    return Promise.resolve("OK");
  },
};
mock.module("@kompose/redis", () => ({
  createSubscriber: () => fakeRedis,
  redis: fakeRedis,
}));

const { GoogleCalendarCacheService } = await import("./cache");
const { invalidateGoogleCalendarEvents } = await import("./refresh");

const link = {
  accountId: "provider-1",
  id: "account-1",
  providerId: "google",
  userId: "user-1",
} as const;
const event = (id: string) => ({
  end: { dateTime: "2026-11-16T09:30:00-05:00" },
  id,
  start: { dateTime: "2026-11-16T09:00:00-05:00" },
});
const occurrence = "series_20261116T140000Z";
const range = ["2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z"] as const;

const change = (calendarId: string, userId: string = link.userId) => ({
  channel: `user:${userId}`,
  message: {
    payload: { accountId: "provider-1", calendarId },
    type: "google-calendar",
  },
});
const invalidate = (params: {
  calendarIds: [string, ...string[]];
  recurringEventId?: string;
}) =>
  invalidateGoogleCalendarEvents({
    accountId: link.accountId,
    linkedAccountId: link.id,
    eventId: occurrence,
    userId: link.userId,
    ...params,
  });

/** Populate lists and single events, then check which keys survived the write. */
const cachedAfter = <A, E>(
  write: Effect.Effect<A, E, typeof GoogleCalendarCacheService.Identifier>,
  owner: LinkedAccount = link
) =>
  Effect.gen(function* () {
    const cache = yield* GoogleCalendarCacheService;
    const list = (calendarId: string) =>
      cache.events(owner, calendarId, ...range);
    const single = (eventId: string) => cache.event(owner, "work", eventId);
    const calendarIds = ["work", "home", "other"];
    const eventIds = [occurrence, "series", "unrelated"];
    for (const calendarId of calendarIds) {
      yield* Effect.succeed([event(occurrence)]).pipe(list(calendarId));
    }
    for (const eventId of eventIds) {
      yield* Effect.succeed(event(eventId)).pipe(single(eventId));
    }

    const exit = yield* Effect.exit(write);

    const miss = Effect.fail("cache miss");
    const lists = yield* Effect.filter(calendarIds, (id) =>
      miss.pipe(list(id), Effect.isSuccess)
    );
    const events = yield* Effect.filter(eventIds, (id) =>
      miss.pipe(single(id), Effect.isSuccess)
    );
    return { events, exit, lists };
  }).pipe(Effect.provide(GoogleCalendarCacheService.layer), Effect.runPromise);

describe("invalidateGoogleCalendarEvents", () => {
  beforeEach(() => {
    store.clear();
    published.length = 0;
  });

  test("after a write through an occurrence, clears it, its series and the calendar's events, and tells the user", async () => {
    const result = await cachedAfter(
      invalidate({ calendarIds: ["work"], recurringEventId: "series" })
    );

    expect(result.exit).toEqual(Exit.succeed(undefined));
    expect(result.events).toEqual(["unrelated"]);
    expect(result.lists).toEqual(["home", "other"]);
    expect(published).toEqual([change("work")]);
  });

  test.skipIf(!process.env.DATABASE_URL)(
    "a following edit reads the series once and invalidates it even when Google refuses the write",
    async () => {
      const { context, db, id: userId } = await createTestUser();
      const { account } = await import("@kompose/db/schema/auth");
      const { updateEvent } = await import("./service");
      const owner = { ...link, id: crypto.randomUUID(), userId };
      const now = new Date();
      await db.insert(account).values({
        ...owner,
        accessToken: "test-token",
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        createdAt: now,
        updatedAt: now,
      });

      // An imported event can have another organizer but no guests.
      const organizer = { email: "other@example.com" };
      const eventId = (input: Parameters<typeof fetch>[0]) => {
        const { pathname } = new URL(
          input instanceof Request ? input.url : input
        );
        return pathname.split("/").at(-1);
      };
      const google = (
        input: Parameters<typeof fetch>[0],
        init?: RequestInit
      ) => {
        if (init?.method === "PUT") {
          return Promise.resolve(
            Response.json(
              { error: { message: "Google refused" } },
              { status: 403 }
            )
          );
        }
        return Promise.resolve(
          Response.json(
            eventId(input) === occurrence
              ? { ...event(occurrence), organizer, recurringEventId: "series" }
              : {
                  ...event("series"),
                  organizer,
                  recurrence: ["RRULE:FREQ=WEEKLY"],
                }
          )
        );
      };
      using fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(google, { preconnect: fetch.preconnect })
      );
      const write = updateEvent(userId, {
        accountId: owner.accountId,
        calendarId: "work",
        event: { ...event(occurrence), summary: "Edited" },
        eventId: occurrence,
        scope: "following",
      }).pipe(Effect.provide(context["effect/context"]));
      const result = await cachedAfter(write, owner);

      expect(
        Option.getOrUndefined(Exit.findErrorOption(result.exit))
      ).toMatchObject({
        _tag: "GoogleApiError",
        cause: { status: 403 },
      });
      expect(result.events).toEqual(["unrelated"]);
      expect(result.lists).toEqual(["home", "other"]);
      expect(published).toEqual([change("work", userId)]);
      const requests = fetchSpy.mock.calls.map(
        ([input, init]) => `${init?.method} ${eventId(input)}`
      );
      expect(requests).toEqual([
        `GET ${occurrence}`,
        "GET series",
        "PUT series",
      ]);
    }
  );

  test("a move clears and tells both calendars", async () => {
    const result = await cachedAfter(
      invalidate({ calendarIds: ["work", "home"], recurringEventId: "series" })
    );

    expect(result.lists).toEqual(["other"]);
    expect(published).toHaveLength(2);
    expect(published).toEqual(
      expect.arrayContaining([change("work"), change("home")])
    );
  });

  test("a write to a single event leaves other events cached", async () => {
    const result = await cachedAfter(invalidate({ calendarIds: ["work"] }));

    expect(result.events).toEqual(["series", "unrelated"]);
  });
});
