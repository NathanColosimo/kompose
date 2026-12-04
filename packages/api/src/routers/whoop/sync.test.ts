import { describe, expect, mock, spyOn, test } from "bun:test";
import type { Effect } from "effect";
import { Layer, ManagedRuntime } from "effect";
import { Temporal } from "temporal-polyfill";

// Run with a migrated scratch DATABASE_URL. Redis and the WHOOP API are faked.
describe.skipIf(!process.env.DATABASE_URL)("WHOOP sync", () => {
  test("stores WHOOP days, lets days.list read them, and follows WHOOP's changes", async () => {
    // Yesterday in UTC, with every record in UTC, so the day is the same
    // wherever and whenever the test runs.
    const today = Temporal.Now.plainDateISO("UTC");
    const day = today.subtract({ days: 1 }).toString();
    const dayBefore = today.subtract({ days: 2 }).toString();
    const record = {
      created_at: `${day}T12:00:00Z`,
      score_state: "SCORED",
      timezone_offset: "+00:00",
      updated_at: `${day}T12:00:00Z`,
      user_id: 123,
    };
    const sleepId = crypto.randomUUID();
    const napId = crypto.randomUUID();
    const workoutId = crypto.randomUUID();
    let stepCount: number | string | null | undefined = 8234;
    // What WHOOP has. The tests change it, as WHOOP's data changes.
    const whoop = {
      cycles: [
        {
          ...record,
          end: `${day}T22:30:00Z`,
          id: 1,
          score: { kilojoule: 8368, strain: 12.4 },
          start: `${dayBefore}T22:00:00Z`,
          get step_count() {
            return stepCount;
          },
        },
      ],
      recoveries: [
        {
          ...record,
          cycle_id: 1,
          score: { recovery_score: 81 },
          sleep_id: sleepId,
        },
      ],
      sleeps: [
        {
          ...record,
          cycle_id: 1,
          end: `${day}T06:00:00Z`,
          id: sleepId,
          nap: false,
          score: {
            sleep_performance_percentage: 88,
            stage_summary: {
              total_light_sleep_time_milli: 4 * 3_600_000,
              total_rem_sleep_time_milli: 1.5 * 3_600_000,
              total_slow_wave_sleep_time_milli: 1.5 * 3_600_000,
            },
          },
          start: `${dayBefore}T22:00:00Z`,
        },
        {
          ...record,
          cycle_id: 1,
          end: `${day}T14:30:00Z`,
          id: napId,
          nap: true,
          score_state: "PENDING_SCORE",
          start: `${day}T14:00:00Z`,
        },
      ],
      workouts: [
        {
          ...record,
          end: `${day}T18:00:00Z`,
          id: workoutId,
          score: {
            altitude_gain_meter: 41.2,
            average_heart_rate: 142,
            distance_meter: 5210,
            kilojoule: 2092,
            max_heart_rate: 171,
            strain: 8.2,
            zone_durations: {
              zone_five_milli: 0,
              zone_four_milli: 300_000,
              zone_one_milli: 600_000,
              zone_three_milli: 1_200_000,
              zone_two_milli: 1_500_000,
              zone_zero_milli: 0,
            },
          },
          sport_name: "weightlifting_msk",
          start: `${day}T17:00:00Z`,
        },
      ],
    };
    const fetches: string[] = [];
    const routes = new Map<string, keyof typeof whoop>([
      ["/developer/v2/activity/sleep", "sleeps"],
      ["/developer/v2/activity/workout", "workouts"],
      ["/developer/v2/cycle", "cycles"],
      ["/developer/v2/recovery", "recoveries"],
    ]);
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
    const { account, user } = await import("@kompose/db/schema/auth");
    const { connectionTable } = await import("@kompose/db/schema/connection");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { daysRouter } = await import("../days/router");
    const { WhoopService } = await import("./service");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, WhoopService.layer)
    );

    const userId = `whoop-sync-${crypto.randomUUID()}`;
    const testUser = {
      createdAt: new Date(),
      email: `${userId}@example.com`,
      emailVerified: true,
      id: userId,
      name: "WHOOP sync test",
      updatedAt: new Date(),
    };
    const accountId = `whoop-account-${crypto.randomUUID()}`;
    const connectionId = crypto.randomUUID();
    // WHOOP user IDs are integers; a random one keeps runs apart.
    const whoopUserId = String(Math.floor(Math.random() * 1e9));
    const now = new Date();
    await db.insert(user).values(testUser);
    await db.insert(account).values({
      accessToken: "test-token",
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      accountId: whoopUserId,
      createdAt: now,
      id: accountId,
      providerId: "whoop",
      refreshToken: "test-refresh",
      scope: "offline read:cycles",
      updatedAt: now,
      userId,
    });
    await db
      .insert(connectionTable)
      .values({ accountId, id: connectionId, pluginId: "whoop", userId });

    const run = <A, E>(
      use: (
        service: (typeof WhoopService)["Service"]
      ) => Effect.Effect<A, E, Layer.Success<typeof DatabaseLive>>
    ) => runtime.runPromise(WhoopService.use(use));
    // This procedure consumes only the services supplied by this runtime.
    const context = {
      "effect/context": await runtime.context(),
      user: testUser,
    } as import("../../context").Context;
    const readRange = (startDate: string, endDate: string) =>
      call(daysRouter.list, { endDate, startDate }, { context });
    const readDay = () => readRange(day, day);
    const workoutDetails = async () =>
      (await readDay()).activities.flatMap((activity) =>
        activity.kind === "workout" ? [activity.details] : []
      );
    const syncedFrom = async () => {
      const [connection] = await db
        .select()
        .from(connectionTable)
        .where(eq(connectionTable.id, connectionId));
      return connection?.syncedFrom;
    };
    const lists = ["cycles", "recoveries", "sleeps", "workouts"];
    const fetchWhoop = (input: Parameters<typeof fetch>[0]) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const name = routes.get(url.pathname);
      if (name) {
        fetches.push(name);
        return Promise.resolve(Response.json({ records: whoop[name] }));
      }

      const separator = url.pathname.lastIndexOf("/");
      const parent = routes.get(url.pathname.slice(0, separator));
      if (parent === "sleeps" || parent === "workouts") {
        fetches.push(`get ${parent}`);
        const id = url.pathname.slice(separator + 1);
        const found = whoop[parent].find((item) => item.id === id);
        return Promise.resolve(
          found ? Response.json(found) : new Response(null, { status: 404 })
        );
      }
      throw new Error(`Unexpected fetch: ${url.pathname}`);
    };
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(fetchWhoop, { preconnect: fetch.preconnect })
    );

    try {
      // The first read stores 90 days of history.
      const first = await readDay();
      const activity = {
        date: day,
        id: expect.any(String),
        pluginId: "whoop" as const,
        title: null,
      };
      expect(first.activities).toEqual([
        {
          ...activity,
          details: { asleepMinutes: 7 * 60, nap: false },
          endAt: `${day}T06:00:00.000Z`,
          kind: "sleep",
          startAt: `${dayBefore}T22:00:00.000Z`,
        },
        {
          ...activity,
          // WHOOP hasn't scored the nap.
          details: { asleepMinutes: null, nap: true },
          endAt: `${day}T14:30:00.000Z`,
          kind: "sleep",
          startAt: `${day}T14:00:00.000Z`,
        },
        {
          ...activity,
          details: {
            averageHeartRate: 142,
            distanceMeters: 5210,
            elevationGainMeters: 41.2,
            energyBurnedKcal: expect.closeTo(500, 0),
            heartRateZoneMinutes: [0, 10, 25, 20, 5, 0],
            maxHeartRate: 171,
            strain: 8.2,
          },
          endAt: `${day}T18:00:00.000Z`,
          kind: "workout",
          startAt: `${day}T17:00:00.000Z`,
          // WHOOP's "weightlifting_msk", as its own app names it.
          title: "Weightlifting",
        },
      ]);
      expect(
        Object.fromEntries(
          first.metrics.map(({ metric, value }) => [metric, value])
        )
      ).toEqual({
        // 8368 kJ.
        energy_burned_kcal: expect.closeTo(2000, 0),
        recovery_score: 81,
        sleep_duration_min: 7 * 60,
        sleep_performance: 88,
        steps: 8234,
        strain: 12.4,
      });
      expect(fetches.sort()).toEqual(lists);
      expect(await syncedFrom()).toBe(today.subtract({ days: 90 }).toString());

      // Every later read of those days answers from the stored rows.
      expect(await readDay()).toEqual(first);
      expect(fetches).toHaveLength(4);

      // A jump to days long before the stored history fetches those days
      // alone, on every read, and leaves the history where it was.
      const daysAgo = (days: number) => today.subtract({ days }).toString();
      await readRange(daysAgo(200), daysAgo(180));
      await readRange(daysAgo(200), daysAgo(180));
      expect(fetches).toHaveLength(12);
      expect(await syncedFrom()).toBe(daysAgo(90));

      // A read that reaches the stored history extends it.
      await readRange(daysAgo(120), daysAgo(85));
      await readRange(daysAgo(120), daysAgo(85));
      expect(fetches).toHaveLength(16);
      expect(await syncedFrom()).toBe(daysAgo(120));

      // A webhook for a changed workout fetches its days again and tells
      // the owner's clients.
      fetches.length = 0;
      const [workout] = whoop.workouts;
      if (!workout) {
        throw new Error("No workout");
      }
      workout.score.kilojoule = 0;
      workout.score.strain = 9.9;
      const changed = (type: string, id: string, forUser = whoopUserId) =>
        run((service) =>
          service.dataChanged({ id, type, whoopUserId: forUser })
        );
      await changed("workout.updated", workoutId);
      expect(fetches.sort()).toEqual([...lists, "get workouts"].sort());
      expect(published).toEqual([
        {
          channel: `user:${userId}`,
          message: JSON.stringify({ payload: {}, type: "days" }),
        },
      ]);
      expect(await workoutDetails()).toEqual([
        expect.objectContaining({ energyBurnedKcal: 0, strain: 9.9 }),
      ]);

      // WHOOP sends a sleep's and its recovery's webhooks together, so two
      // syncs of the same days run at once.
      await Promise.all([
        changed("sleep.updated", sleepId),
        changed("recovery.updated", sleepId),
      ]);
      expect(published).toHaveLength(3);

      // A deleted workout can't be read from WHOOP: its stored row names
      // the days, and the sync removes it.
      fetches.length = 0;
      whoop.workouts = [];
      await changed("workout.deleted", workoutId);
      expect(fetches.sort()).toEqual(lists);
      expect(await workoutDetails()).toEqual([]);
      expect(published).toHaveLength(4);

      // A record that was never stored, or a WHOOP user nobody has linked,
      // changes nothing.
      fetches.length = 0;
      await changed("workout.deleted", crypto.randomUUID());
      await changed("sleep.updated", sleepId, `${whoopUserId}0`);
      expect(fetches).toEqual([]);
      expect(published).toHaveLength(4);

      // A client connecting fetches the recent days again: a day's strain
      // has no webhook. A second client right after it doesn't.
      const [cycle] = whoop.cycles;
      if (!cycle) {
        throw new Error("No cycle");
      }
      cycle.score.strain = 14;
      stepCount = 0;
      await run((service) => service.syncRecent(userId));
      await run((service) => service.syncRecent(userId));
      expect(fetches.sort()).toEqual(lists);
      expect(published).toHaveLength(5);
      const refreshed = (await readDay()).metrics;
      expect(refreshed.find(({ metric }) => metric === "strain")?.value).toBe(
        14
      );
      expect(refreshed.find(({ metric }) => metric === "steps")?.value).toBe(0);

      // Older responses can omit steps. Missing or unusable counts must not
      // stop other metrics from refreshing or leave a stale count behind.
      const refreshWithoutSteps = async (count: string | null | undefined) => {
        stepCount = count;
        cycle.score.strain += 1;
        await changed("sleep.updated", sleepId);
        const { metrics } = await readDay();
        expect(metrics.find(({ metric }) => metric === "strain")?.value).toBe(
          cycle.score.strain
        );
        expect(metrics.some(({ metric }) => metric === "steps")).toBe(false);
      };
      await refreshWithoutSteps("unavailable");
      await refreshWithoutSteps(undefined);
      await refreshWithoutSteps(null);

      // An edit moves the sleep, and its cycle's records with it, to the
      // day before. The day they left is fetched again too.
      const [sleep] = whoop.sleeps;
      if (!sleep) {
        throw new Error("No sleep");
      }
      sleep.end = `${dayBefore}T23:50:00Z`;
      await changed("sleep.updated", sleepId);
      expect(await readDay()).toEqual({ activities: [], metrics: [] });
      expect((await readRange(dayBefore, dayBefore)).metrics).toHaveLength(5);

      // Unlinking deletes the stored data with the connection.
      await db.delete(account).where(eq(account.id, accountId));
      expect(await readRange(dayBefore, day)).toEqual({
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
