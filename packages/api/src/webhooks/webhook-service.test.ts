import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import type { Account } from "better-auth";
import { Layer, ManagedRuntime } from "effect";

describe.skipIf(!process.env.DATABASE_URL)(
  "watch renewal when a client connects, with Postgres",
  () => {
    const userId = `connect-test-${crypto.randomUUID()}`;
    const now = new Date();
    const linked: Account = {
      accessToken: "test-token",
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      accountId: "provider",
      createdAt: now,
      id: `connect-account-${crypto.randomUUID()}`,
      providerId: "google",
      updatedAt: now,
      userId,
    };
    const DAY_MS = 86_400_000;
    const CALENDAR_LIST_PATH = "/calendar/v3/users/me/calendarList";
    let googleRequests: string[] = [];
    const fetchSpy = spyOn(globalThis, "fetch");
    let modules: {
      db: typeof import("@kompose/db/legacy")["db"];
      eq: typeof import("drizzle-orm")["eq"];
      schema: typeof import("@kompose/db/schema/auth");
      subs: typeof import("@kompose/db/schema/webhook-subscription")["webhookSubscriptionTable"];
      service: typeof import("./webhook-service")["WebhookService"];
    };
    let runtime: ManagedRuntime.ManagedRuntime<
      | import("./webhook-service").WebhookService
      | import("@kompose/db").Database,
      never
    >;
    const connect = () =>
      runtime.runPromise(
        modules.service.use((service) => service.renewDueWatches({ userId }))
      );
    const saveWatch = (
      config: import("@kompose/db/schema/webhook-subscription").WebhookSubscriptionConfig,
      expiresInMs: number
    ) =>
      modules.db.insert(modules.subs).values({
        accountId: linked.id,
        config,
        expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
        id: crypto.randomUUID(),
        provider: "google",
        providerAccountId: linked.accountId,
        userId,
      });
    beforeAll(async () => {
      const [
        { db },
        { eq },
        schema,
        { webhookSubscriptionTable },
        { WebhookService },
        { DatabaseLive },
      ] = await Promise.all([
        import("@kompose/db/legacy"),
        import("drizzle-orm"),
        import("@kompose/db/schema/auth"),
        import("@kompose/db/schema/webhook-subscription"),
        import("./webhook-service"),
        import("@kompose/db"),
      ]);
      modules = {
        db,
        eq,
        schema,
        service: WebhookService,
        subs: webhookSubscriptionTable,
      };
      runtime = ManagedRuntime.make(
        Layer.mergeAll(WebhookService.layer, DatabaseLive)
      );
      await db.insert(schema.user).values({
        createdAt: now,
        email: `${userId}@example.com`,
        id: userId,
        name: "Connect test",
        updatedAt: now,
      });
      await db.insert(schema.account).values(linked);
      const googleApi: typeof fetch = Object.assign(
        // biome-ignore lint/suspicious/useAwait: fetch returns a promise
        async (input: Parameters<typeof fetch>[0]) => {
          const { pathname } = new URL(String(input));
          googleRequests.push(pathname);
          if (pathname === CALENDAR_LIST_PATH) {
            return Response.json({ items: [{ id: "work", summary: "Work" }] });
          }
          // Watch calls fail: these tests are about whether Google is asked.
          return Response.json({ error: {} }, { status: 400 });
        },
        { preconnect: fetch.preconnect }
      );
      fetchSpy.mockImplementation(googleApi);
    });
    beforeEach(async () => {
      googleRequests = [];
      await modules.db
        .delete(modules.subs)
        .where(modules.eq(modules.subs.accountId, linked.id));
    });
    afterAll(async () => {
      fetchSpy.mockRestore();
      if (modules) {
        await modules.db
          .delete(modules.schema.user)
          .where(modules.eq(modules.schema.user.id, userId));
      }
      if (runtime) {
        await runtime.dispose();
      }
    });

    test("no Google call while every stored watch is far from expiry", async () => {
      await saveWatch(
        { resourceId: "resource", type: "google-calendar-list" },
        20 * DAY_MS
      );
      await saveWatch(
        {
          calendarId: "work",
          resourceId: "resource",
          type: "google-calendar-events",
        },
        20 * DAY_MS
      );

      await connect();

      expect(googleRequests).toEqual([]);
    });

    test("a watch close to expiry sends the account to Google", async () => {
      await saveWatch(
        { resourceId: "resource", type: "google-calendar-list" },
        20 * DAY_MS
      );
      await saveWatch(
        {
          calendarId: "work",
          resourceId: "resource",
          type: "google-calendar-events",
        },
        3_600_000
      );

      await connect();

      expect(googleRequests).toContain(CALENDAR_LIST_PATH);
    });

    test("a newly linked account, with no watches yet, goes to Google", async () => {
      await connect();

      expect(googleRequests).toContain(CALENDAR_LIST_PATH);
    });
  }
);
