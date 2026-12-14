import { describe, expect, test } from "bun:test";
import { webhookSubscriptionTable as subscriptions } from "@kompose/db/schema/webhook-subscription";
import { eq } from "drizzle-orm";
import { createWatchAccount, mockGoogleFetch } from "./watch-fixture.test";

const DAY_MS = 86_400_000;
const CALENDAR_LIST_PATH = "/calendar/v3/users/me/calendarList";

async function requestsOnConnect(watches?: { eventsExpireInMs: number }) {
  const { appRuntime, linked, saveWatch } = await createWatchAccount();
  const { renewDueWatches } = await import("./webhook-service");
  const googleRequests: string[] = [];
  mockGoogleFetch((input) => {
    const { pathname } = new URL(String(input));
    googleRequests.push(pathname);
    if (pathname === CALENDAR_LIST_PATH) {
      return Promise.resolve(
        Response.json({ items: [{ id: "work", summary: "Work" }] })
      );
    }
    // Watch calls fail: these tests are about whether Google is asked.
    return Promise.resolve(Response.json({ error: {} }, { status: 400 }));
  });

  if (watches) {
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
      watches.eventsExpireInMs
    );
  }
  await appRuntime.runPromise(renewDueWatches(linked.userId));
  return googleRequests;
}

describe.skipIf(!process.env.DATABASE_URL)(
  "watch renewal when a client connects, with Postgres",
  () => {
    test("no Google call while every stored watch is far from expiry", async () => {
      const googleRequests = await requestsOnConnect({
        eventsExpireInMs: 20 * DAY_MS,
      });
      expect(googleRequests).toEqual([]);
    });

    test("a watch close to expiry sends the account to Google", async () => {
      const googleRequests = await requestsOnConnect({
        eventsExpireInMs: 3_600_000,
      });
      expect(googleRequests).toContain(CALENDAR_LIST_PATH);
    });

    test("an unsupported calendar does not interrupt setup for the others", async () => {
      const { appRuntime, db, linked } = await createWatchAccount();
      const { renewDueWatches } = await import("./webhook-service");
      const reason = "pushNotSupportedForRequestedResource";
      mockGoogleFetch((input, init) => {
        const { pathname } = new URL(String(input));
        if (pathname === CALENDAR_LIST_PATH) {
          const items = ["unsupported", "work"].map((id) => ({
            id,
            summary: id,
          }));
          return Promise.resolve(Response.json({ items }));
        }
        if (pathname.endsWith("/unsupported/events/watch")) {
          const error = { errors: [{ reason }] };
          return Promise.resolve(Response.json({ error }, { status: 400 }));
        }
        const channel = JSON.parse(String(init?.body));
        return Promise.resolve(
          Response.json({ id: channel.id, resourceId: pathname })
        );
      });

      await appRuntime.runPromise(renewDueWatches(linked.userId));
      const rows = await db
        .select({ config: subscriptions.config })
        .from(subscriptions)
        .where(eq(subscriptions.accountId, linked.id));
      expect(rows.map(({ config }) => config.resourceId).sort()).toEqual([
        "/calendar/v3/calendars/work/events/watch",
        `${CALENDAR_LIST_PATH}/watch`,
      ]);
    });

    test("a newly linked account, with no watches yet, goes to Google", async () => {
      expect(await requestsOnConnect()).toContain(CALENDAR_LIST_PATH);
    });
  }
);
