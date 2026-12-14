import { describe, expect, test } from "bun:test";
import { account } from "@kompose/db/schema/auth";
import { webhookSubscriptionTable as subscriptions } from "@kompose/db/schema/webhook-subscription";
import {
  GoogleCalendar,
  makeGoogleCalendarService,
} from "@kompose/google-cal/client";
import type { Account } from "better-auth";
import { eq } from "drizzle-orm";
import { Effect, Exit } from "effect";
import { createWatchAccount, mockGoogleFetch } from "../watch-fixture.test";

async function setup(onWatch?: (count: number) => Promise<void>) {
  const { appRuntime, db, linked, saveWatch } = await createWatchAccount();
  const { GoogleCalendarWebhookService } = await import("./webhook-service");
  const service = await appRuntime.runPromise(
    GoogleCalendarWebhookService.make
  );
  const [existing] = await saveWatch(
    { resourceId: "resource", type: "google-calendar-list" },
    1000
  );
  if (existing?.config.type !== "google-calendar-list") {
    throw new Error("Missing list subscription");
  }
  const existingSubscription = { ...existing, config: existing.config };
  const rows = () =>
    db
      .select({ active: subscriptions.active, id: subscriptions.id })
      .from(subscriptions)
      .where(eq(subscriptions.accountId, linked.id));
  const stops: string[] = [];
  const created: string[] = [];
  const savedAtStop: { active: boolean; id: string }[][] = [];
  const fetchSpy = mockGoogleFetch(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith("/watch")) {
      created.push(body.id);
      await onWatch?.(created.length);
      return Response.json({
        expiration: String(Date.now() + 86_400_000),
        id: body.id,
        resourceId: "resource",
      });
    }
    if (url.endsWith("/channels/stop")) {
      stops.push(body.id);
      savedAtStop.push(await rows());
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected Google request: ${url}`);
  });
  const client = makeGoogleCalendarService(linked.accessToken);
  const renew = (link: Account = linked) =>
    appRuntime.runPromiseExit(
      service
        .refreshListWatch({
          account: link,
          existingSubscription,
          userId: linked.userId,
        })
        .pipe(Effect.provideService(GoogleCalendar, client))
    );
  return {
    created,
    db,
    fetchSpy,
    linked,
    oldId: existing.id,
    renew,
    rows,
    savedAtStop,
    stops,
  };
}

describe.skipIf(!process.env.DATABASE_URL)(
  "watch renewal with Postgres",
  () => {
    test("a failed renewal leaves the old channel running; replacements are saved before it stops", async () => {
      const { created, fetchSpy, oldId, renew, rows, savedAtStop, stops } =
        await setup();
      fetchSpy.mockResolvedValueOnce(
        Response.json({ error: { message: "watch rejected" } }, { status: 400 })
      );
      expect(Exit.isFailure(await renew())).toBe(true);
      expect(await rows()).toEqual([{ active: true, id: oldId }]);
      expect(stops).toEqual([]);
      expect(Exit.isSuccess(await renew())).toBe(true);
      expect(stops).toEqual([oldId]);
      expect(created).toHaveLength(1);
      const replacement = created.map((id) => ({ active: true, id }));
      expect(await rows()).toEqual(replacement);
      expect(savedAtStop).toEqual([replacement]);
    });

    test("a failed save stops the new channel and leaves the old one running", async () => {
      const { created, linked, oldId, renew, rows, stops } = await setup();
      expect(
        Exit.isFailure(await renew({ ...linked, id: "missing-account" }))
      ).toBe(true);
      expect(created).toHaveLength(1);
      expect(stops).toEqual(created);
      expect(await rows()).toEqual([{ active: true, id: oldId }]);
    });

    test("overlapping renewals retain one channel and stop the losing replacement", async () => {
      const bothStarted = Promise.withResolvers<void>();
      const { created, oldId, renew, rows, stops } = await setup((count) => {
        if (count === 2) {
          bothStarted.resolve();
        }
        return bothStarted.promise;
      });
      const results = await Promise.all([renew(), renew()]);
      expect(results.every(Exit.isSuccess)).toBe(true);
      expect(created).toHaveLength(2);
      expect(stops).toContain(oldId);
      expect(stops).toHaveLength(2);
      const running = created.filter((id) => !stops.includes(id));
      expect(running).toHaveLength(1);
      expect(await rows()).toEqual(running.map((id) => ({ active: true, id })));
    });

    test("unlink stops channels and an in-flight renewal cannot reactivate its old row", async () => {
      const gate = Promise.withResolvers<void>();
      const started = Promise.withResolvers<void>();
      const { created, db, linked, oldId, renew, rows, savedAtStop, stops } =
        await setup(() => {
          started.resolve();
          return gate.promise;
        });
      const renewal = renew();
      await started.promise;
      const { auth } = await import("@kompose/auth");
      const hook = auth.options.databaseHooks?.account?.delete?.before;
      if (!hook) {
        throw new Error("Missing account deletion hook");
      }
      await hook(linked);
      expect(stops).toEqual([oldId]);
      expect(savedAtStop).toEqual([[{ id: oldId, active: false }]]);
      gate.resolve();
      expect(Exit.isSuccess(await renewal)).toBe(true);
      expect(stops).toEqual([oldId, ...created]);
      expect(await rows()).toEqual([{ active: false, id: oldId }]);
      await db.delete(account).where(eq(account.id, linked.id));
      expect(await rows()).toEqual([]);
    });
  }
);
