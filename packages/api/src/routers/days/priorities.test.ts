import { describe, expect, mock, test } from "bun:test";
import { Layer, ManagedRuntime } from "effect";

// Run with a migrated scratch DATABASE_URL. No provider requests are needed.
describe.skipIf(!process.env.DATABASE_URL)("day metric sources", () => {
  test("keeps nutrition and sleep records together per user and day", async () => {
    const published: string[] = [];
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        eval: () => Promise.resolve([1, 60_000]),
        publish: (_channel: string, message: string) => {
          published.push(message);
          return Promise.resolve(1);
        },
      },
    }));
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { user } = await import("@kompose/db/schema/auth");
    const { connectionTable } = await import("@kompose/db/schema/connection");
    const { dayMetricTable } = await import("@kompose/db/schema/day-metric");
    const { inArray } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { CronometerService } = await import("../cronometer/service");
    const { WhoopService } = await import("../whoop/service");
    const { daysRouter } = await import("./router");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, WhoopService.layer, CronometerService.layer)
    );
    const addUser = async () => {
      const id = crypto.randomUUID();
      const testUser = {
        createdAt: new Date(),
        email: `${id}@example.com`,
        emailVerified: true,
        id,
        name: "Sources test",
        updatedAt: new Date(),
      };
      await db.insert(user).values(testUser);
      const phone = crypto.randomUUID();
      const diary = crypto.randomUUID();
      await db.insert(connectionTable).values([
        { id: phone, pluginId: "apple-health", userId: id },
        {
          id: diary,
          pluginId: "cronometer",
          syncedFrom: "2026-01-01",
          userId: id,
        },
      ]);
      const date = "2026-11-05";
      await db.insert(dayMetricTable).values([
        { connectionId: phone, date, metric: "protein_g", value: 0 },
        { connectionId: phone, date, metric: "fat_g", value: 42 },
        { connectionId: diary, date, metric: "energy_eaten_kcal", value: 1900 },
        { connectionId: diary, date, metric: "carbohydrates_g", value: 200 },
        { connectionId: diary, date, metric: "protein_g", value: 90 },
        { connectionId: diary, date, metric: "fat_g", value: 60 },
        { connectionId: diary, date, metric: "fat_target_g", value: 65 },
        { connectionId: diary, date, metric: "protein_target_g", value: 120 },
        {
          connectionId: diary,
          date,
          metric: "carbohydrates_target_g",
          value: 245,
        },
        {
          connectionId: diary,
          date,
          metric: "energy_target_kcal",
          value: 2100,
        },
        {
          connectionId: phone,
          date: "2026-11-06",
          metric: "protein_target_g",
          value: 125,
        },
        {
          connectionId: diary,
          date: "2026-11-06",
          metric: "protein_target_g",
          value: 110,
        },
        {
          connectionId: diary,
          date: "2026-11-06",
          metric: "protein_g",
          value: 70,
        },
      ]);
      // These handlers use only the runtime and authenticated user.
      const context = {
        "effect/context": await runtime.context(),
        user: testUser,
      } as import("../../context").Context;
      return { context, id, phone };
    };
    const owner = await addUser();
    const other = await addUser();
    const values = async (options: typeof owner) => {
      const { metrics } = await call(
        daysRouter.list,
        { startDate: "2026-11-05", endDate: "2026-11-06" },
        options
      );
      return metrics.map((row) => row.value).sort((a, b) => a - b);
    };
    try {
      const defaults = [60, 65, 70, 90, 110, 120, 200, 245, 1900, 2100];
      const sources = ["apple-health", "cronometer"] as const;
      expect(await values(owner)).toEqual(defaults);
      await call(
        daysRouter.setSourcePriority,
        { metrics: ["nutrition_intake"], sources: [...sources] },
        owner
      );
      expect(published).toHaveLength(1);
      // Apple Health's partial intake gets no Cronometer targets. A target
      // alone on the next day cannot displace Cronometer's actual diary.
      expect(await values(owner)).toEqual([0, 42, 70, 110]);
      expect(await values(other)).toEqual(defaults);
      expect(await call(daysRouter.sourcePriorities, undefined, owner)).toEqual(
        [
          {
            metric: "nutrition_intake",
            sources: [...sources],
            partialCoverage: {
              "apple-health": ["fat_g", "protein_g", "protein_target_g"],
            },
          },
        ]
      );
      await call(
        daysRouter.setSourcePriority,
        { metrics: ["nutrition_intake"], sources: null },
        owner
      );
      expect(await values(owner)).toEqual(defaults);
      const invalid = [
        {
          metrics: ["nutrition_intake", "sleep"],
          sources: [...sources],
        },
        {
          metrics: ["nutrition_intake"],
          sources: ["cronometer", "cronometer"],
        },
        { metrics: ["nutrition_intake"], sources: ["apple-health", "whoop"] },
      ] as const;
      await Promise.all(
        invalid.map(async (input) => {
          const request = call(
            daysRouter.setSourcePriority,
            { metrics: [...input.metrics], sources: [...input.sources] },
            owner
          );
          await expect(request).rejects.toMatchObject({ code: "BAD_REQUEST" });
        })
      );
      expect(published).toHaveLength(2);

      // A group edit can also include an independent metric with different providers.
      const third = crypto.randomUUID();
      await db.insert(connectionTable).values({
        id: third,
        pluginId: "whoop",
        userId: owner.id,
        syncedFrom: "2026-01-01",
      });
      await db.insert(dayMetricTable).values([
        {
          connectionId: third,
          date: "2026-11-05",
          metric: "steps",
          value: 1000,
        },
        {
          connectionId: owner.phone,
          date: "2026-11-05",
          metric: "steps",
          value: 800,
        },
      ]);
      await call(
        daysRouter.setSourcePriority,
        {
          metrics: ["nutrition_intake", "steps"],
          sources: [...sources, "whoop"],
        },
        owner
      );
      expect(await values(owner)).toEqual([0, 42, 70, 110, 800]);
      await call(
        daysRouter.setSourcePriority,
        { metrics: ["steps"], sources: null },
        owner
      );
      expect(await values(owner)).toEqual([0, 42, 70, 110, 1000]);

      const date = "2026-11-05";
      await db.insert(dayMetricTable).values([
        { connectionId: third, date, metric: "sleep_duration_min", value: 480 },
        { connectionId: third, date, metric: "sleep_performance", value: 88 },
        { connectionId: third, date, metric: "recovery_score", value: 85 },
        {
          connectionId: owner.phone,
          date,
          metric: "sleep_duration_min",
          value: 460,
        },
      ]);
      await call(
        daysRouter.setSourcePriority,
        {
          metrics: ["sleep"],
          sources: ["apple-health", "whoop"],
        },
        owner
      );
      expect(await values(owner)).toEqual([0, 42, 70, 85, 110, 460, 1000]);
    } finally {
      await db.delete(user).where(inArray(user.id, [owner.id, other.id]));
      await runtime.dispose();
    }
  });
});
