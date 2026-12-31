import { describe, expect, mock, test } from "bun:test";
import { Effect } from "effect";
import {
  allowRequest,
  unexpectedSubscription,
} from "../routers/redis-fixture.test";
import { createTestUser } from "../routers/user-fixture.test";

// Run with a migrated scratch DATABASE_URL. Only Redis and provider calls are faked.
describe.skipIf(!process.env.DATABASE_URL)("linked account caches", () => {
  test("unlink blocks cached reads and relink fetches fresh data", async () => {
    const values = new Map<string, string>();
    let cacheReads = 0;
    let providerReads = 0;
    mock.module("@kompose/redis", () => ({
      createSubscriber: unexpectedSubscription,
      redis: {
        eval: allowRequest,
        get: (key: string) => {
          cacheReads += 1;
          return Promise.resolve(values.get(key) ?? null);
        },
        set: (key: string, value: string) => {
          values.set(key, value);
          return Promise.resolve("OK");
        },
      },
    }));
    const { GoogleCalendar } = await import("@kompose/google-cal/client");
    mock.module("@kompose/google-cal/client", () => ({
      GoogleCalendar,
      makeGoogleCalendarService: () => ({
        listCalendars: () =>
          Effect.sync(() => {
            providerReads += 1;
            return [{ id: "calendar", summary: "Calendar" }];
          }),
      }),
    }));
    const { account } = await import("@kompose/db/schema/auth");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { googleCalRouter } = await import("../routers/google-cal/router");
    const { context, db, id: userId } = await createTestUser();
    const now = new Date();
    const accountId = `cache-account-${crypto.randomUUID()}`;
    const insertAccount = (id: string) =>
      db.insert(account).values({
        accessToken: "test-token",
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        accountId: "provider",
        createdAt: now,
        id,
        providerId: "google",
        refreshToken: "test-refresh",
        scope: "offline",
        updatedAt: now,
        userId,
      });
    const read = () =>
      call(
        googleCalRouter.calendars.list,
        { accountId: "provider" },
        { context }
      );
    await insertAccount(accountId);
    await read();
    await read();
    expect(providerReads).toBe(1);
    const readsBeforeUnlink = cacheReads;
    await db.delete(account).where(eq(account.id, accountId));
    await expect(read()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(cacheReads).toBe(readsBeforeUnlink);
    await insertAccount(`${accountId}-relinked`);
    await read();
    expect(providerReads).toBe(2);
  });
});
