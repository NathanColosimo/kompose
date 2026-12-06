import { describe, expect, mock, test } from "bun:test";
import { ManagedRuntime } from "effect";

// Run with a migrated scratch DATABASE_URL. Redis and Better Auth are faked.
describe.skipIf(!process.env.DATABASE_URL)("a plugin the phone feeds", () => {
  test("connects without an account, stores the days the phone sends, and deletes them on disconnect", async () => {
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
    mock.module("@kompose/auth", () => ({
      auth: {
        api: {
          accountInfo: () => {
            throw new Error("A connection without an account has no profile");
          },
        },
      },
    }));
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { user } = await import("@kompose/db/schema/auth");
    const { dayMetricTable } = await import("@kompose/db/schema/day-metric");
    const { eq, inArray } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { pluginsRouter } = await import("../plugins/router");
    const { daysRouter } = await import("./router");
    const runtime = ManagedRuntime.make(DatabaseLive);

    const now = new Date();
    const addUser = async () => {
      const id = `days-write-${crypto.randomUUID()}`;
      const testUser = {
        createdAt: now,
        email: `${id}@example.com`,
        emailVerified: true,
        id,
        name: "Days write test",
        updatedAt: now,
      };
      await db.insert(user).values(testUser);
      // The handlers use only the database from this runtime.
      const context = {
        "effect/context": await runtime.context(),
        user: testUser,
      } as import("../../context").Context;
      return { context, id };
    };
    const owner = await addUser();
    const other = await addUser();
    const pluginId = "apple-health" as const;
    const numbers = (context: typeof owner.context) =>
      call(
        daysRouter.list,
        { endDate: "2026-11-30", startDate: "2026-11-01" },
        { context }
      ).then(({ metrics }) => metrics);
    const write = (
      context: typeof owner.context,
      range: { endDate: string; startDate: string },
      metrics: {
        date: string;
        metric: "fat_g" | "protein_g";
        value: number;
      }[]
    ) => call(daysRouter.write, { ...range, metrics, pluginId }, { context });

    try {
      // Nothing is stored for a plugin the user hasn't connected.
      const november = { endDate: "2026-11-30", startDate: "2026-11-01" };
      const notConnected = await write(owner.context, november, []).catch(
        (error: unknown) => error
      );
      expect(notConnected).toMatchObject({
        code: "NOT_FOUND",
        message: "The apple-health plugin isn't connected.",
      });

      // A range that ends before it starts or runs past 62 days, a day that
      // doesn't exist, and a number outside its write's range are refused.
      const outcome = (request: Promise<unknown>) =>
        request.catch((error: unknown) => error);
      const refusedReads = [
        { endDate: "2026-10-31", startDate: "2026-11-01" },
        { endDate: "2027-01-02", startDate: "2026-11-01" },
        { endDate: "2026-11-31", startDate: "2026-11-01" },
      ].map((range) => outcome(call(daysRouter.list, range, owner)));
      const refusedWrites = ["2026-10-31", "2026-12-01"].map((date) =>
        outcome(
          write(owner.context, november, [
            { date, metric: "protein_g", value: 1 },
          ])
        )
      );
      for (const refused of await Promise.all([
        ...refusedReads,
        ...refusedWrites,
      ])) {
        expect(refused).toMatchObject({ code: "BAD_REQUEST" });
      }
      expect(
        await call(
          daysRouter.list,
          { endDate: "2027-01-01", startDate: "2026-11-01" },
          owner
        )
      ).toEqual({ activities: [], metrics: [] });

      // Connecting twice leaves one connection.
      await call(pluginsRouter.connect, { pluginId }, owner);
      await call(pluginsRouter.connect, { pluginId }, owner);
      await call(pluginsRouter.connect, { pluginId }, other);
      const [connection, ...rest] = await call(
        pluginsRouter.connections,
        undefined,
        owner
      );
      expect(rest).toEqual([]);
      expect(connection).toMatchObject({
        pluginId,
        providerAccountId: null,
        syncedAt: null,
      });

      // A day that doesn't exist, written to a connection, is refused before
      // it reaches the database.
      expect(
        await outcome(
          write(owner.context, { ...november, endDate: "2026-12-01" }, [
            { date: "2026-11-31", metric: "protein_g", value: 1 },
          ])
        )
      ).toMatchObject({ code: "BAD_REQUEST" });

      await write(owner.context, november, [
        { date: "2026-11-27", metric: "protein_g", value: 140 },
        { date: "2026-11-28", metric: "protein_g", value: 152.5 },
      ]);
      await write(other.context, november, [
        { date: "2026-11-28", metric: "protein_g", value: 90 },
      ]);
      expect(await numbers(owner.context)).toEqual([
        { date: "2026-11-27", metric: "protein_g", pluginId, value: 140 },
        { date: "2026-11-28", metric: "protein_g", pluginId, value: 152.5 },
      ]);
      expect(published).toContain(
        JSON.stringify({ payload: {}, type: "days" })
      );
      const [written] = await call(pluginsRouter.connections, undefined, owner);
      expect(Date.parse(written?.syncedAt ?? "")).toBeGreaterThan(
        now.getTime() - 60_000
      );

      // A later write takes the place of its own days only: the 28th changes,
      // and the 27th, outside its range, stays.
      await write(
        owner.context,
        { endDate: "2026-11-30", startDate: "2026-11-28" },
        [{ date: "2026-11-29", metric: "protein_g", value: 120 }]
      );
      expect(await numbers(owner.context)).toEqual([
        { date: "2026-11-27", metric: "protein_g", pluginId, value: 140 },
        { date: "2026-11-29", metric: "protein_g", pluginId, value: 120 },
      ]);

      // A write with no number for a metric leaves that metric's days alone,
      // as when the phone can no longer read it.
      await write(owner.context, november, [
        { date: "2026-11-29", metric: "fat_g", value: 70 },
      ]);
      const afterFat = await numbers(owner.context);
      expect(afterFat).toHaveLength(3);
      expect(afterFat).toEqual(
        expect.arrayContaining([
          { date: "2026-11-27", metric: "protein_g", pluginId, value: 140 },
          { date: "2026-11-29", metric: "protein_g", pluginId, value: 120 },
          { date: "2026-11-29", metric: "fat_g", pluginId, value: 70 },
        ])
      );

      // A long history goes in one write and is stored in full, next to the
      // one number already stored after it. It is more rows than Postgres
      // takes in one statement.
      const firstDay = Date.parse("1975-01-01");
      const history = Array.from({ length: 17_000 }, (_, day) => ({
        date: new Date(firstDay + day * 86_400_000).toISOString().slice(0, 10),
        metric: "protein_g" as const,
        value: day,
      }));
      await write(
        other.context,
        { endDate: history.at(-1)?.date ?? "", startDate: "1975-01-01" },
        history
      );
      const [otherConnection] = await call(
        pluginsRouter.connections,
        undefined,
        other
      );
      expect(
        await db.$count(
          dayMetricTable,
          eq(dayMetricTable.connectionId, otherConnection?.id ?? "")
        )
      ).toBe(17_001);

      // Another user can't disconnect it; its owner can, and the data goes.
      const connectionId = connection?.id ?? "";
      await call(pluginsRouter.disconnect, { connectionId }, other);
      expect(await numbers(owner.context)).toHaveLength(3);
      await call(pluginsRouter.disconnect, { connectionId }, owner);
      expect(await call(pluginsRouter.connections, undefined, owner)).toEqual(
        []
      );
      expect(
        await db
          .select()
          .from(dayMetricTable)
          .where(eq(dayMetricTable.connectionId, connectionId))
      ).toEqual([]);
      expect(await numbers(other.context)).toHaveLength(1);
    } finally {
      await db.delete(user).where(inArray(user.id, [owner.id, other.id]));
      await runtime.dispose();
    }
  });
});
