import { describe, expect, mock, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { allowRequest, unexpectedSubscription } from "../redis-fixture.test";
import { createTestUser } from "../user-fixture.test";

// Run with a migrated scratch DATABASE_URL. Redis, the provider lookup and
// Vercel's waitUntil are faked.
describe.skipIf(!process.env.DATABASE_URL)("plugins.connections", () => {
  test("stores a profile on first read, answers from it after, and refreshes a stale one after the reply", async () => {
    mock.module("@kompose/redis", () => ({
      createSubscriber: unexpectedSubscription,
      redis: { eval: allowRequest },
    }));
    const ada = {
      email: "ada@example.com",
      image: "https://example.com/ada.png",
      name: "Ada",
    };
    let lookups = 0;
    let profile: typeof ada | null = ada;
    mock.module("@kompose/auth", () => ({
      auth: {
        api: {
          accountInfo: () => {
            lookups += 1;
            return profile
              ? Promise.resolve({ user: profile })
              : Promise.reject(new Error("provider down"));
          },
        },
      },
    }));
    const afterReply: Promise<unknown>[] = [];
    mock.module("@vercel/functions", () => ({
      waitUntil: (work: Promise<unknown>) => {
        afterReply.push(work);
      },
    }));

    const { account } = await import("@kompose/db/schema/auth");
    const { connectionTable } = await import("@kompose/db/schema/connection");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { pluginsRouter } = await import("./router");

    const { context, db, id: userId } = await createTestUser();
    const accountId = `connections-account-${crypto.randomUUID()}`;
    const connectionId = crypto.randomUUID();
    const now = new Date();
    await db.insert(account).values({
      accountId: "provider",
      createdAt: now,
      id: accountId,
      providerId: "google",
      updatedAt: now,
      userId,
    });
    await db.insert(connectionTable).values({
      accountId,
      id: connectionId,
      pluginId: "google-calendar",
      userId,
    });

    const list = () => call(pluginsRouter.connections, undefined, { context });
    // First read: no stored profile, so it asks the provider and stores it.
    // The account's ID at the provider comes with it, for calendar requests.
    expect(await list()).toMatchObject([
      { ...ada, providerAccountId: "provider" },
    ]);
    expect(lookups).toBe(1);

    // Later reads answer from the row.
    expect(await list()).toMatchObject([ada]);
    expect(lookups).toBe(1);
    expect(afterReply).toHaveLength(0);

    // A profile older than a day: the reply still has the stored one, and
    // the new one is fetched after it.
    await db
      .update(connectionTable)
      .set({
        profileUpdatedAt: Temporal.Now.instant().subtract({ hours: 25 }),
      })
      .where(eq(connectionTable.id, connectionId));
    profile = { ...ada, name: "Ada Lovelace" };
    expect(await list()).toMatchObject([ada]);
    await Promise.all(afterReply);
    expect(lookups).toBe(2);
    expect(await list()).toMatchObject([profile]);
    expect(lookups).toBe(2);

    // A failed refresh keeps what is stored.
    await db
      .update(connectionTable)
      .set({ profileUpdatedAt: Temporal.Instant.from("2026-01-01T00:00:00Z") })
      .where(eq(connectionTable.id, connectionId));
    profile = null;
    afterReply.length = 0;
    await list();
    await Promise.all(afterReply);
    expect(lookups).toBe(3);
    const [row] = await db
      .select()
      .from(connectionTable)
      .where(eq(connectionTable.id, connectionId));
    expect(row).toMatchObject({ ...ada, name: "Ada Lovelace" });

    // A connection that needs reconnecting is never asked.
    await db
      .update(connectionTable)
      .set({ profileUpdatedAt: null, status: "needs-reauth" })
      .where(eq(connectionTable.id, connectionId));
    afterReply.length = 0;
    await list();
    expect(afterReply).toHaveLength(0);
    expect(lookups).toBe(3);
  });
});
