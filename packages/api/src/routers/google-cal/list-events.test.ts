import { describe, expect, mock, test } from "bun:test";
import { Effect, Layer, ManagedRuntime, Tracer } from "effect";

// Run with a migrated scratch DATABASE_URL. Only Redis and Google are faked.
describe.skipIf(!process.env.DATABASE_URL)("googleCal.events.list", () => {
  test("loads each calendar by itself in one request", async () => {
    const values = new Map<string, string>();
    let rateLimitChecks = 0;
    const googleReads: string[] = [];
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        del: (...keys: string[]) =>
          Promise.resolve(keys.filter((key) => values.delete(key)).length),
        eval: () => {
          rateLimitChecks += 1;
          return Promise.resolve([1, 60_000]);
        },
        get: (key: string) => Promise.resolve(values.get(key) ?? null),
        scan: (_cursor: string, _match: string, pattern: string) =>
          Promise.resolve([
            "0",
            [...values.keys()].filter((key) =>
              key.startsWith(pattern.slice(0, -1))
            ),
          ]),
        set: (key: string, value: string) => {
          values.set(key, value);
          return Promise.resolve("OK");
        },
      },
    }));
    const { GoogleApiError } = await import("@kompose/google-cal/client");
    mock.module("@kompose/google-cal/client", () => ({
      makeGoogleCalendarService: () => ({
        listEvents: (calendarId: string) => {
          googleReads.push(calendarId);
          return calendarId === "deleted"
            ? Effect.fail(new GoogleApiError({ cause: new Error("Not Found") }))
            : Effect.succeed([
                {
                  end: { dateTime: "2026-11-16T09:30:00-05:00" },
                  id: `${calendarId}-event`,
                  start: { dateTime: "2026-11-16T09:00:00-05:00" },
                },
              ]);
        },
      }),
    }));
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { account, user } = await import("@kompose/db/schema/auth");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { googleCalRouter } = await import("./router");
    const { GoogleCalendarCacheService } = await import("./cache");

    const spans: string[] = [];
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(
        DatabaseLive,
        GoogleCalendarCacheService.layer,
        Layer.succeed(
          Tracer.Tracer,
          Tracer.make({
            span(options) {
              spans.push(options.name);
              return Tracer.nativeTracer.span(options);
            },
          })
        )
      )
    );
    const userId = `events-test-${crypto.randomUUID()}`;
    const linkedAccountId = `events-account-${crypto.randomUUID()}`;
    const now = new Date();
    const testUser = {
      createdAt: now,
      email: `${userId}@example.com`,
      emailVerified: true,
      id: userId,
      name: "Events test",
      updatedAt: now,
    };
    await db.insert(user).values(testUser);
    try {
      await db.insert(account).values({
        accessToken: "test-token",
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        accountId: "linked",
        createdAt: now,
        id: linkedAccountId,
        providerId: "google",
        refreshToken: "test-refresh",
        scope: "offline",
        updatedAt: now,
        userId,
      });
      // This procedure consumes only the services supplied by this runtime.
      const context = {
        "effect/context": await runtime.context(),
        user: testUser,
      } as import("../../context").Context;
      const list = () =>
        call(
          googleCalRouter.events.list,
          {
            calendars: [
              { accountId: "linked", calendarId: "work" },
              { accountId: "unlinked", calendarId: "old" },
              { accountId: "linked", calendarId: "deleted" },
              { accountId: "linked", calendarId: "home" },
            ],
            timeMax: "2026-12-01T05:00:00Z",
            timeMin: "2026-11-01T04:00:00Z",
          },
          { context }
        );

      const results = await list();

      expect(results).toMatchObject([
        { events: [{ id: "work-event" }], status: "loaded" },
        {
          error: {
            code: "PRECONDITION_FAILED",
            message:
              "Couldn't access your Google account. If this keeps happening, reconnect it in Settings.",
          },
          status: "failed",
        },
        { error: { code: "BAD_GATEWAY" }, status: "failed" },
        { events: [{ id: "home-event" }], status: "loaded" },
      ]);
      expect(rateLimitChecks).toBe(1);
      // One lookup per account, not per calendar.
      expect(spans.filter((name) => name === "getLinkedAccount")).toHaveLength(
        2
      );
      expect(googleReads.sort()).toEqual(["deleted", "home", "work"]);

      // Each calendar keeps its own cache entry: clearing one calendar's (as
      // a webhook or an event write does) refetches that calendar only.
      googleReads.length = 0;
      await runtime.runPromise(
        Effect.gen(function* () {
          const cache = yield* GoogleCalendarCacheService;
          yield* cache.invalidateEventLists(userId, linkedAccountId, "home");
        })
      );
      await list();
      expect(googleReads.sort()).toEqual(["deleted", "home"]);
    } finally {
      await db.delete(user).where(eq(user.id, userId));
      await runtime.dispose();
    }
  });
});
