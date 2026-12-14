import { afterAll, onTestFinished } from "bun:test";
import { eq } from "drizzle-orm";
import type { Context } from "../context";

// Bun isolates files. All users in one file share the same runtime and pools.
let dispose: (() => Promise<void>) | undefined;
afterAll(() => dispose?.());

export async function createTestUser() {
  // Load the app only after the test has installed its module mocks.
  const { appRuntime } = await import("../runtime");
  const { db } = await import("@kompose/db/legacy");
  const { user } = await import("@kompose/db/schema/auth");
  dispose ??= async () => {
    await Promise.all([appRuntime.dispose(), db.$client.end()]);
  };

  const id = crypto.randomUUID();
  const now = new Date();
  const context = {
    "effect/context": await appRuntime.context(),
    user: {
      createdAt: now,
      email: `${id}@example.com`,
      emailVerified: true,
      id,
      name: "Router test",
      updatedAt: now,
    },
  } satisfies Context;
  await db.insert(user).values(context.user);
  onTestFinished(async () => {
    await db.delete(user).where(eq(user.id, id));
  });
  return { appRuntime, context, db, id };
}
