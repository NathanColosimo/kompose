import { describe, expect, test } from "bun:test";
import { createWatchAccount, mockGoogleFetch } from "./watch-fixture.test";

const DAY_MS = 86_400_000;
const CALENDAR_LIST_PATH = "/calendar/v3/users/me/calendarList";

async function requestsOnConnect(watches?: { eventsExpireInMs: number }) {
  const { appRuntime, linked, saveWatch } = await createWatchAccount();
  const { WebhookService } = await import("./webhook-service");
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
  await appRuntime.runPromise(
    WebhookService.use((service) =>
      service.renewDueWatches({ userId: linked.userId })
    )
  );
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

    test("a newly linked account, with no watches yet, goes to Google", async () => {
      expect(await requestsOnConnect()).toContain(CALENDAR_LIST_PATH);
    });
  }
);
