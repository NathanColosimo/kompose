import { mock, onTestFinished, spyOn } from "bun:test";
import { account } from "@kompose/db/schema/auth";
import type { WebhookSubscriptionConfig } from "@kompose/db/schema/webhook-subscription";
import { webhookSubscriptionTable } from "@kompose/db/schema/webhook-subscription";
import { Temporal } from "temporal-polyfill";
import { createTestUser } from "../routers/user-fixture.test";

// Importing the app runtime would open an unused Redis connection.
mock.module("@kompose/redis", () => ({ createSubscriber: mock(), redis: {} }));

export async function createWatchAccount() {
  const { appRuntime, db, id: userId } = await createTestUser();
  const now = new Date();
  const linked = {
    accessToken: "test-token",
    accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
    accountId: crypto.randomUUID(),
    createdAt: now,
    id: crypto.randomUUID(),
    providerId: "google",
    updatedAt: now,
    userId,
  };
  await db.insert(account).values(linked);

  const saveWatch = (config: WebhookSubscriptionConfig, expiresInMs: number) =>
    db
      .insert(webhookSubscriptionTable)
      .values({
        accountId: linked.id,
        config,
        expiresAt: Temporal.Now.instant().add({ milliseconds: expiresInMs }),
        id: crypto.randomUUID(),
        provider: "google",
        providerAccountId: linked.accountId,
        userId,
      })
      .returning();
  return { appRuntime, db, linked, saveWatch };
}

export function mockGoogleFetch(
  respond: (...args: Parameters<typeof fetch>) => Promise<Response>
) {
  const googleApi = Object.assign(respond, { preconnect: fetch.preconnect });
  const spy = spyOn(globalThis, "fetch").mockImplementation(googleApi);
  onTestFinished(() => spy.mockRestore());
  return spy;
}
