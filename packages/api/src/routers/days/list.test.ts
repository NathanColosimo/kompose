import { describe, expect, mock, onTestFinished, test } from "bun:test";
import type { DayMetric } from "@kompose/db/schema/day-metric";
import type { PluginId } from "@kompose/plugins";
import { call } from "@orpc/server";
import { eq } from "drizzle-orm";
import { Layer, ManagedRuntime } from "effect";
import type { SourcePriority } from "./contract";

const publish = mock(() => Promise.resolve(1));
mock.module("@kompose/redis", () => ({
  createSubscriber: () => {
    throw new Error("Unexpected subscription");
  },
  redis: { eval: () => Promise.resolve([1, 60_000]), publish },
}));
mock.module("@kompose/whoop/client", () => ({
  createWhoopClient: () => {
    throw new Error("Stored days need no request to WHOOP");
  },
}));

const date = "2026-11-05";
const tomorrow = "2026-11-06";
const phone = "apple-health";
const diary = "cronometer";
const reading = (
  pluginId: "whoop" | typeof phone | typeof diary,
  metric: DayMetric,
  value: number,
  day = date
) => ({
  date: day,
  metric,
  pluginId,
  value,
});

async function reader(rows: ReturnType<typeof reading>[]) {
  const { db } = await import("@kompose/db/legacy");
  const { DatabaseLive } = await import("@kompose/db");
  const { account, user } = await import("@kompose/db/schema/auth");
  const { connectionTable } = await import("@kompose/db/schema/connection");
  const { dayMetricTable } = await import("@kompose/db/schema/day-metric");
  const { CronometerService } = await import("../cronometer/service");
  const { WhoopService } = await import("../whoop/service");
  const { daysRouter } = await import("./router");
  const runtime = ManagedRuntime.make(
    Layer.mergeAll(DatabaseLive, WhoopService.layer, CronometerService.layer)
  );
  const now = new Date();
  const id = crypto.randomUUID();
  const testUser = {
    createdAt: now,
    email: `${id}@example.com`,
    emailVerified: true,
    id,
    name: "Days list test",
    updatedAt: now,
  };
  onTestFinished(async () => {
    await db.delete(user).where(eq(user.id, id));
    await runtime.dispose();
  });
  await db.insert(user).values(testUser);
  await db.insert(account).values({
    accountId: id,
    createdAt: now,
    id,
    providerId: "whoop",
    updatedAt: now,
    userId: id,
  });
  const connections = {
    whoop: crypto.randomUUID(),
    [phone]: crypto.randomUUID(),
    [diary]: crypto.randomUUID(),
  };
  const common = { userId: id, syncedFrom: "2026-01-01" };
  await db.insert(connectionTable).values([
    { ...common, id: connections.whoop, pluginId: "whoop", accountId: id },
    { ...common, id: connections[phone], pluginId: phone },
    { ...common, id: connections[diary], pluginId: diary },
  ]);
  await db.insert(dayMetricTable).values(
    rows.map(({ pluginId, ...row }) => ({
      ...row,
      connectionId: connections[pluginId],
    }))
  );
  // These handlers need only the database and the two sync services.
  const context = {
    "effect/context": await runtime.context(),
    user: testUser,
  } as import("../../context").Context;
  const list = () =>
    call(daysRouter.list, { startDate: date, endDate: tomorrow }, { context });
  return {
    list,
    whoop: connections.whoop,
    metrics: async () =>
      (await list()).metrics.sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.metric.localeCompare(b.metric)
      ),
    priorities: () => call(daysRouter.sourcePriorities, undefined, { context }),
    save: (metrics: SourcePriority["metric"][], sources: PluginId[] | null) =>
      call(daysRouter.setSourcePriority, { metrics, sources }, { context }),
  };
}

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("days.list", () => {
  test("returns only the user's activities and resolves each number in plugin order", async () => {
    const { db } = await import("@kompose/db/legacy");
    const { activityTable } = await import("@kompose/db/schema/activity");
    const strain = reading("whoop", "strain", 8.2);
    const protein = reading(phone, "protein_g", 120);
    const owner = await reader([strain, reading(phone, "strain", 3), protein]);
    const other = await reader([reading("whoop", "strain", 15)]);
    const workout = {
      date,
      endAt: "2026-11-05T18:00:00.000Z",
      kind: "workout",
      startAt: "2026-11-05T17:00:00.000Z",
      title: "running",
    } as const;
    const id = crypto.randomUUID();
    const activity = {
      ...workout,
      details: { strain: 8.2 },
      endAt: new Date(workout.endAt),
      externalId: "workout",
      startAt: new Date(workout.startAt),
    };
    await db.insert(activityTable).values([
      { ...activity, connectionId: owner.whoop, id },
      { ...activity, connectionId: other.whoop, id: crypto.randomUUID() },
    ]);
    expect((await owner.list()).activities).toEqual([
      { ...workout, details: { strain: 8.2 }, id, pluginId: "whoop" },
    ]);
    expect(await owner.metrics()).toEqual([protein, strain]);
  });

  test("one diary supplies intake and targets, falling back on a day with only a target", async () => {
    const intake = [
      reading(phone, "fat_g", 42),
      reading(phone, "protein_g", 0),
    ];
    const fallback = [
      reading(diary, "protein_g", 70, tomorrow),
      reading(diary, "protein_target_g", 110, tomorrow),
    ];
    const defaults = [
      reading(diary, "carbohydrates_g", 200),
      reading(diary, "carbohydrates_target_g", 245),
      reading(diary, "energy_eaten_kcal", 1900),
      reading(diary, "energy_target_kcal", 2100),
      reading(diary, "fat_g", 60),
      reading(diary, "fat_target_g", 65),
      reading(diary, "protein_g", 90),
      reading(diary, "protein_target_g", 120),
    ];
    const rows = [
      ...intake,
      ...defaults,
      reading(phone, "protein_target_g", 125, tomorrow),
      ...fallback,
    ];
    const owner = await reader(rows);
    const other = await reader(rows);
    publish.mockClear();
    await owner.save(["nutrition_intake"], [phone, diary]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await owner.priorities()).toEqual([
      {
        metric: "nutrition_intake",
        sources: [phone, diary],
        partialCoverage: {
          [phone]: ["fat_g", "protein_g", "protein_target_g"],
        },
      },
    ]);
    expect(await owner.metrics()).toEqual([...intake, ...fallback]);
    expect(await other.metrics()).toEqual([...defaults, ...fallback]);
    await owner.save(["nutrition_intake"], null);
    expect(await owner.metrics()).toEqual([...defaults, ...fallback]);
  });

  test("one bulk order applies only to each metric's sources and can be reset individually", async () => {
    const protein = reading(phone, "protein_g", 100);
    const steps = reading(phone, "steps", 800);
    const whoopSteps = reading("whoop", "steps", 1000);
    const owner = await reader([
      protein,
      reading(diary, "protein_g", 90),
      steps,
      whoopSteps,
    ]);
    await owner.save(["nutrition_intake", "steps"], [phone, diary, "whoop"]);
    expect(await owner.metrics()).toEqual([protein, steps]);
    await owner.save(["steps"], null);
    expect(await owner.metrics()).toEqual([protein, whoopSteps]);
  });

  test("a partial sleep record keeps its own duration without borrowing a score or changing recovery", async () => {
    const duration = reading(phone, "sleep_duration_min", 460);
    const recovery = reading("whoop", "recovery_score", 85);
    const owner = await reader([
      duration,
      recovery,
      reading("whoop", "sleep_duration_min", 480),
      reading("whoop", "sleep_performance", 88),
    ]);
    await owner.save(["sleep"], [phone, "whoop"]);
    expect(await owner.metrics()).toEqual([recovery, duration]);
  });

  test("rejects stale groups, duplicate and unreported sources without publishing", async () => {
    const { save } = await reader([
      reading(phone, "protein_g", 20),
      reading(diary, "protein_g", 15),
    ]);
    publish.mockClear();
    const error = { code: "BAD_REQUEST" };
    await expect(
      save(["nutrition_intake", "sleep"], [phone, diary])
    ).rejects.toMatchObject(error);
    await expect(
      save(["nutrition_intake"], [diary, diary])
    ).rejects.toMatchObject(error);
    await expect(
      save(["nutrition_intake"], [phone, "whoop"])
    ).rejects.toMatchObject(error);
    expect(publish).not.toHaveBeenCalled();
  });
});
