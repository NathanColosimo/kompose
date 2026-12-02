import { describe, expect, mock, test } from "bun:test";
import { Effect, Layer, ManagedRuntime } from "effect";
import { uuidv7 } from "uuidv7";

// Run with a migrated scratch DATABASE_URL. Redis, the token lookup and
// Google are faked.
describe.skipIf(!process.env.DATABASE_URL)("widgets.snapshot", () => {
  test("returns the tasks alone without Google, and leaves out only what it can't read", async () => {
    const cached = new Map<string, string>();
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        eval: () => Promise.resolve([1, 60_000]),
        get: (key: string) => Promise.resolve(cached.get(key) ?? null),
        set: (key: string, value: string) => {
          cached.set(key, value);
          return Promise.resolve("OK");
        },
      },
    }));
    const { APIError } = await import("better-auth/api");
    const id = crypto.randomUUID();
    const revokedAccountId = `account-revoked-${id}`;
    mock.module("@kompose/auth", () => ({
      auth: {
        api: {
          getAccessToken: ({ body }: { body: { accountId: string } }) =>
            body.accountId === revokedAccountId
              ? Promise.reject(new APIError("BAD_REQUEST"))
              : Promise.resolve({ accessToken: "token" }),
        },
      },
    }));
    const start = new Date();
    start.setUTCMinutes(0, 0, 0);
    const eventReads: string[] = [];
    mock.module("@kompose/google-cal/client", () => ({
      makeGoogleCalendarService: () => ({
        listCalendars: () =>
          Effect.succeed([
            { backgroundColor: "#0b8043", id: "work", summary: "Work" },
            { id: "home", summary: "Home" },
          ]),
        // An event keeps its calendar's color without the palette.
        listColors: () => Effect.fail(new Error("Colors are down")),
        listEvents: (calendarId: string) =>
          Effect.sync(() => {
            eventReads.push(calendarId);
            return [
              {
                end: { dateTime: start.toISOString() },
                id: `${calendarId}-event`,
                start: { dateTime: start.toISOString() },
                summary: "Standup",
              },
            ];
          }),
      }),
    }));

    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { account, user } = await import("@kompose/db/schema/auth");
    const { taskTable } = await import("@kompose/db/schema/task");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { GoogleCalendarCacheService } = await import("../google-cal/cache");
    const { TagService } = await import("../tag/client");
    const { TaskService } = await import("../task/client");
    const { widgetsRouter } = await import("./router");
    const { RPCHandler } = await import("@orpc/server/fetch");
    const { appRouter } = await import("../index");

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(
        DatabaseLive,
        GoogleCalendarCacheService.layer,
        TagService.layer,
        TaskService.layer
      )
    );
    const testUser = {
      createdAt: start,
      email: `${id}@example.com`,
      emailVerified: true,
      id: `widgets-test-${id}`,
      name: "Widgets test",
      updatedAt: start,
    };
    await db.insert(user).values(testUser);
    await db.insert(taskTable).values({
      id: uuidv7(),
      startDate: start.toISOString().slice(0, 10),
      title: "Write report",
      userId: testUser.id,
    });

    try {
      // The handler uses only the services of this runtime.
      const context = {
        "effect/context": await runtime.context(),
        user: testUser,
      } as import("../../context").Context;
      const snapshot = (
        calendars: { accountId: string; calendarId: string }[] | null
      ) =>
        call(
          widgetsRouter.snapshot,
          { calendars, timeZone: "UTC" },
          { context }
        );
      const eventIds = async (
        calendars: { accountId: string; calendarId: string }[] | null
      ) => (await snapshot(calendars)).days[0]?.blocks.map((block) => block.id);

      // No Google account linked.
      const tasksOnly = await snapshot(null);
      expect(tasksOnly.tasks).toMatchObject([
        { section: "unplanned", title: "Write report" },
      ]);
      expect(tasksOnly.days).toHaveLength(7);
      expect(tasksOnly.days[0]).toMatchObject({
        allDay: [{ kind: "task", title: "Write report" }],
        blocks: [],
        openTaskCount: 1,
      });

      const linkAccount = (accountId: string, rowId: string) =>
        db.insert(account).values({
          accountId,
          createdAt: start,
          id: rowId,
          providerId: "google",
          updatedAt: start,
          userId: testUser.id,
        });
      await linkAccount("google-ok", `account-ok-${id}`);
      await linkAccount("google-revoked", revokedAccountId);

      // Every calendar of the account that can be read; the tasks stay.
      const everything = await snapshot(null);
      expect(everything.tasks).toHaveLength(1);
      expect(
        everything.days[0]?.blocks.map((block) => [block.id, block.color])
      ).toEqual([
        ["google-ok:work:work-event", "#a8e6c6"],
        ["google-ok:home:home-event", null],
      ]);

      // A chosen calendar, and entries that no longer exist.
      expect(
        await eventIds([
          { accountId: "google-unlinked", calendarId: "work" },
          { accountId: "google-ok", calendarId: "deleted" },
          { accountId: "google-revoked", calendarId: "work" },
          { accountId: "google-ok", calendarId: "home" },
        ])
      ).toEqual(["google-ok:home:home-event"]);
      expect(await eventIds([])).toEqual([]);

      // Later snapshots answer from the cache.
      expect(eventReads).toEqual(["work", "home"]);

      await expect(
        call(
          widgetsRouter.snapshot,
          { calendars: null, timeZone: "Mars/Olympus" },
          { context }
        )
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      // What the widget's decoder gets over HTTP: plain JSON, so the RPC
      // envelope is `json` alone, with no `meta`.
      const { response } = await new RPCHandler(appRouter).handle(
        new Request("http://localhost/api/rpc/widgets/snapshot", {
          body: JSON.stringify({ json: { calendars: [], timeZone: "UTC" } }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
        { context, prefix: "/api/rpc" }
      );
      expect(await response?.json()).toEqual({
        json: { ...(await snapshot([])), generatedAt: expect.any(String) },
      });
    } finally {
      await db.delete(user).where(eq(user.id, testUser.id));
      await runtime.dispose();
    }
  });
});
