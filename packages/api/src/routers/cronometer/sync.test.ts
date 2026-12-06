import { describe, expect, mock, spyOn, test } from "bun:test";
import { Layer, ManagedRuntime } from "effect";
import { Temporal } from "temporal-polyfill";

/** The parts of a request that the fake Cronometer reads. */
interface CronometerRequest {
  auth: { token: string | null; userId: number | null };
  day?: string;
  email?: string;
  password?: string;
  timezone?: string | null;
}

// Run with a migrated scratch DATABASE_URL. Redis and Cronometer are faked.
describe.skipIf(!process.env.DATABASE_URL)("Cronometer sync", () => {
  test("signs in with a password, stores each day's nutrition, and signs in again when the session ends", async () => {
    const today = Temporal.Now.plainDateISO("UTC");
    const daysAgo = (days: number) => today.subtract({ days }).toString();
    const day = daysAgo(1);
    const emptiedDay = daysAgo(2);
    /** A day as Cronometer writes it: no leading zeros. */
    const cronometerDay = (date: string) => {
      const { day: dayOfMonth, month, year } = Temporal.PlainDate.from(date);
      return `${year}-${month}-${dayOfMonth}`;
    };

    // What Cronometer has. The test changes it, as the user's diary changes.
    const cronometer = {
      diary: new Map([
        [cronometerDay(day), ["oats", "pasta"]],
        [cronometerDay(emptiedDay), ["oats"]],
      ]),
      password: "correct horse",
      servings: new Map([
        ["oats", { carbs_g: 60, fat_g: 6, protein_g: 12, total: 380 }],
        ["pasta", { carbs_g: 90, fat_g: 10, protein_g: 20, total: 520 }],
      ]),
      sessions: new Set<string>(),
      targets: { carbs: 250, energy: 2000, fat: 70, protein: 150 },
    };
    const email = `cronometer-${crypto.randomUUID()}@example.com`;
    const requests: string[] = [];
    const refused = (error: string) => Response.json({ error, result: "FAIL" });
    const answer = (pathname: string, body: CronometerRequest) => {
      requests.push(pathname);
      if (pathname === "/api/v2/login") {
        // A time zone here would replace the one on the account.
        expect(body.timezone).toBeNull();
        if (body.email !== email || body.password !== cronometer.password) {
          return refused("Invalid email or password");
        }
        const sessionKey = crypto.randomUUID();
        cronometer.sessions.add(sessionKey);
        return Response.json({ id: 42, result: "SUCCESS", sessionKey });
      }
      if (
        body.auth.userId !== 42 ||
        !cronometer.sessions.has(body.auth.token ?? "")
      ) {
        return refused("Authentication Failed");
      }
      if (pathname === "/api/v2/get_diary") {
        const servings = cronometer.diary.get(body.day ?? "") ?? [];
        const total = (nutrient: "carbs_g" | "fat_g" | "protein_g" | "total") =>
          servings.reduce(
            (sum, id) => sum + (cronometer.servings.get(id)?.[nutrient] ?? 0),
            0
          );
        return Response.json({
          diary: [
            { name: "Morning walk", type: "Exercise" },
            ...servings.map((servingId) => ({
              foodId: 1,
              servingId,
              type: "Serving",
            })),
          ],
          summary: {
            consumed: {
              carbs_g: total("carbs_g"),
              fat_g: total("fat_g"),
              protein_g: total("protein_g"),
              total: total("total"),
            },
            macros: cronometer.targets,
          },
        });
      }
      throw new Error(`Unexpected fetch: ${pathname}`);
    };
    const fetchCronometer = (
      input: Parameters<typeof fetch>[0],
      init?: RequestInit
    ) => {
      const { pathname } = new URL(
        input instanceof Request ? input.url : input
      );
      return Promise.resolve(answer(pathname, JSON.parse(String(init?.body))));
    };
    const signIns = () =>
      requests.filter((path) => path === "/api/v2/login").length;

    const published: { channel: string; message: string }[] = [];
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        // The rate limiter's script: allowed.
        eval: () => Promise.resolve([1, 60_000]),
        publish: (channel: string, message: string) => {
          published.push({ channel, message });
          return Promise.resolve(1);
        },
      },
    }));
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { user } = await import("@kompose/db/schema/auth");
    const { connectionTable } = await import("@kompose/db/schema/connection");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { daysRouter } = await import("../days/router");
    const { pluginsRouter } = await import("../plugins/router");
    const { cronometerRouter } = await import("./router");
    const { CronometerService } = await import("./service");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, CronometerService.layer)
    );

    const userId = `cronometer-sync-${crypto.randomUUID()}`;
    const testUser = {
      createdAt: new Date(),
      email: `${userId}@example.com`,
      emailVerified: true,
      id: userId,
      name: "Cronometer sync test",
      updatedAt: new Date(),
    };
    await db.insert(user).values(testUser);
    // These procedures consume only the services supplied by this runtime.
    const context = {
      "effect/context": await runtime.context(),
      user: testUser,
    } as import("../../context").Context;
    const connect = (password: string) =>
      call(cronometerRouter.connect, { email, password }, { context });
    const readRange = (startDate: string, endDate: string) =>
      call(daysRouter.list, { endDate, startDate }, { context });
    const numbers = async (date: string) =>
      Object.fromEntries(
        (await readRange(date, date)).metrics.map(({ metric, value }) => [
          metric,
          value,
        ])
      );
    const stored = async () => {
      const [connection] = await db
        .select()
        .from(connectionTable)
        .where(eq(connectionTable.userId, userId));
      return connection;
    };
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(fetchCronometer, { preconnect: fetch.preconnect })
    );

    try {
      // A password Cronometer refuses connects nothing.
      expect(
        await connect("wrong").catch((error: unknown) => error)
      ).toMatchObject({
        code: "BAD_REQUEST",
        message: "Cronometer didn't accept that email and password.",
      });
      expect(await stored()).toBeUndefined();

      // The right one stores the connection, with the password encrypted
      // under Better Auth's current key and never sent to a client.
      await connect(cronometer.password);
      const connection = await stored();
      if (!connection) {
        throw new Error("No connection");
      }
      expect(connection).toMatchObject({
        accountId: null,
        // The version of the key that encrypted it.
        credential: expect.stringContaining("$ba$2$"),
        email,
        pluginId: "cronometer",
        status: "active",
      });
      expect(
        await call(pluginsRouter.connections, undefined, { context })
      ).toEqual([
        {
          providerAccountId: null,
          email,
          id: connection.id,
          image: null,
          name: "",
          pluginId: "cronometer",
          status: "active",
          syncedAt: null,
        },
      ]);
      expect(published).toHaveLength(1);

      // The first read stores 30 days of history, with the session the
      // connection signed in with.
      expect(await numbers(day)).toEqual({
        carbohydrates_g: 150,
        carbohydrates_target_g: 250,
        energy_eaten_kcal: 900,
        energy_target_kcal: 2000,
        fat_g: 16,
        fat_target_g: 70,
        protein_g: 32,
        protein_target_g: 150,
      });
      expect((await stored())?.syncedFrom).toBe(daysAgo(30));
      expect(signIns()).toBe(2);

      // Every later read of those days answers from the stored rows.
      requests.length = 0;
      expect(await numbers(emptiedDay)).toMatchObject({
        energy_eaten_kcal: 380,
      });
      expect(requests).toEqual([]);

      // Cronometer ends the session, and the diary changes. A client
      // connecting signs in again, once, and stores the days as they now are:
      // a day the user emptied has no numbers left. A second client right
      // after it fetches nothing.
      cronometer.sessions.clear();
      cronometer.diary.set(cronometerDay(day), ["oats"]);
      cronometer.diary.delete(cronometerDay(emptiedDay));
      const syncRecent = () =>
        runtime.runPromise(
          CronometerService.use((service) => service.syncRecent(userId))
        );
      await syncRecent();
      await syncRecent();
      expect(signIns()).toBe(1);
      expect(published).toHaveLength(2);
      requests.length = 0;
      expect(await numbers(day)).toMatchObject({ energy_eaten_kcal: 380 });
      expect(await numbers(emptiedDay)).toEqual({});
      expect(requests).toEqual([]);

      // The user changes the password at Cronometer. The next syncs can't
      // sign in, so the connection needs reconnecting. A read still answers
      // from what is stored, and nothing signs in again until the user does,
      // not even a sync that was waiting: Cronometer locks an account out
      // after a few refused sign-ins.
      cronometer.sessions.clear();
      cronometer.password = "new password";
      await Promise.all([
        readRange(daysAgo(200), daysAgo(190)),
        readRange(daysAgo(250), daysAgo(240)),
      ]);
      expect((await stored())?.status).toBe("needs-reauth");
      expect(signIns()).toBe(1);
      await readRange(daysAgo(200), daysAgo(190));
      expect(signIns()).toBe(1);
      expect(await numbers(day)).toMatchObject({ energy_eaten_kcal: 380 });

      // Connecting again with the new password restores the same connection.
      await connect(cronometer.password);
      expect(await stored()).toMatchObject({
        id: connection.id,
        status: "active",
      });

      // Cronometer ends the session while two reads of days never stored
      // run at once. One signs in; the other uses the session it stored.
      cronometer.sessions.clear();
      requests.length = 0;
      await Promise.all([
        readRange(daysAgo(300), daysAgo(299)),
        readRange(daysAgo(400), daysAgo(399)),
      ]);
      expect(signIns()).toBe(1);
      expect((await stored())?.status).toBe("active");

      // Disconnecting deletes the stored data with the connection.
      await call(
        pluginsRouter.disconnect,
        { connectionId: connection.id },
        { context }
      );
      expect(await readRange(emptiedDay, day)).toEqual({
        activities: [],
        metrics: [],
      });
    } finally {
      fetchSpy.mockRestore();
      await db.delete(user).where(eq(user.id, userId));
      await runtime.dispose();
    }
  });
});
