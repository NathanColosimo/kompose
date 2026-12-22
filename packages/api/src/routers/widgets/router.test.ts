import { describe, expect, mock, test } from "bun:test";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../user-fixture.test";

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
    const { GoogleCalendar } = await import("@kompose/google-cal/client");
    mock.module("@kompose/google-cal/client", () => ({
      GoogleCalendar,
      makeGoogleCalendarService: () => ({
        listCalendars: () =>
          Effect.succeed([
            { backgroundColor: "#0b8043", id: "work", summary: "Work" },
            { id: "home", summary: "Home" },
          ]),
        // An event keeps its calendar's color without the palette.
        listColors: () => Effect.fail(new Error("Colors are down")),
        listEvents: (calendarId: string) =>
          Effect.succeed([
            {
              end: { dateTime: start.toISOString() },
              id: `${calendarId}-event`,
              start: { dateTime: start.toISOString() },
              summary: "Standup",
            },
          ]),
      }),
    }));

    const { account } = await import("@kompose/db/schema/auth");
    const { taskTable } = await import("@kompose/db/schema/task");
    const { call } = await import("@orpc/server");
    const { widgetsRouter } = await import("./router");

    const { context, db, id: userId } = await createTestUser();
    await db.insert(taskTable).values({
      id: uuidv7(),
      startDate: Temporal.PlainDate.from(start.toISOString().slice(0, 10)),
      title: "Write report",
      userId,
    });

    const snapshot = (
      calendars?: { accountId: string; calendarId: string }[]
    ) =>
      call(widgetsRouter.snapshot, { calendars, timeZone: "UTC" }, { context });
    const eventIds = async (
      calendars?: { accountId: string; calendarId: string }[]
    ) => (await snapshot(calendars)).blocks.map((block) => block.id);

    // No Google account linked.
    const tasksOnly = await snapshot();
    expect(tasksOnly.tasks).toMatchObject([
      { section: "unplanned", title: "Write report" },
    ]);
    expect(tasksOnly.allDay).toEqual([
      { color: null, kind: "task", title: "Write report" },
    ]);

    const { taskRouter } = await import("../task/router");
    const yesterday = Temporal.Now.plainDateISO("UTC").subtract({ days: 1 });
    const [first] = await call(
      taskRouter.create,
      {
        title: "Stretch",
        startDate: yesterday.toString(),
        recurrence: { freq: "DAILY", interval: 1, count: 1 },
      },
      { context }
    );
    if (!first) {
      throw new Error("Missing first occurrence");
    }
    const moved = { id: first.id, scope: "this" } as const;
    await call(
      taskRouter.update,
      { ...moved, task: { startDate: yesterday.add({ days: 1 }).toString() } },
      { context }
    );
    expect((await snapshot()).tasks.map((task) => task.id)).toContain(first.id);
    await call(
      taskRouter.update,
      { ...moved, task: { status: "done" } },
      { context }
    );
    expect(
      (await snapshot()).tasks.find((task) => task.id === first.id)?.section
    ).toBe("done");

    const linkAccount = (accountId: string, rowId: string) =>
      db.insert(account).values({
        accountId,
        createdAt: start,
        id: rowId,
        providerId: "google",
        updatedAt: start,
        userId,
      });
    await linkAccount("google-ok", `account-ok-${id}`);
    await linkAccount("google-revoked", revokedAccountId);

    // Every calendar of the account that can be read; the tasks stay.
    const everything = await snapshot();
    expect(everything.tasks).toHaveLength(2);
    expect(everything.blocks.map((block) => [block.id, block.color])).toEqual([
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
  });
});
