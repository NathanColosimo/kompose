import { describe, expect, mock, spyOn, test } from "bun:test";
import { ManagedRuntime } from "effect";

// Run with a migrated scratch DATABASE_URL. Better Auth is the real one, on
// that database; only Redis and WHOOP's API are faked.
describe.skipIf(!process.env.DATABASE_URL)("plugins.disconnect", () => {
  test("disconnects an account's connection through Better Auth and the phone's directly, and only the owner's", async () => {
    process.env.SKIP_ENV_VALIDATION ??= "1";
    process.env.BETTER_AUTH_SECRET ??= "test-secret-that-is-at-least-32-chars";
    process.env.BETTER_AUTH_SECRET_V2 ??=
      "test-secret-v2-that-is-at-least-32-chars";
    const stored = new Map<string, string>();
    const published: string[] = [];
    const set = (key: string, value: string) => {
      stored.set(key, value);
      return Promise.resolve("OK");
    };
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        del: (...keys: string[]) =>
          Promise.resolve(keys.filter((key) => stored.delete(key)).length),
        eval: () => Promise.resolve([1, 60_000]),
        get: (key: string) => Promise.resolve(stored.get(key) ?? null),
        publish: (_channel: string, message: string) => {
          published.push(message);
          return Promise.resolve(1);
        },
        set,
        setex: (key: string, _ttl: number, value: string) => set(key, value),
      },
    }));
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 204 })
    );
    /** The requests sent to a provider, which here is only WHOOP. */
    const whoopCalls = () =>
      fetchSpy.mock.calls.map(([input, init]) => ({
        authorization: new Headers(init?.headers).get("authorization"),
        request: `${init?.method} ${String(input)}`,
      }));

    const { auth } = await import("@kompose/auth");
    const { makeSignature } = await import("better-auth/crypto");
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { account, user } = await import("@kompose/db/schema/auth");
    const { connectionTable } = await import("@kompose/db/schema/connection");
    const { dayMetricTable } = await import("@kompose/db/schema/day-metric");
    const { eq, inArray } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { pluginsRouter } = await import("./router");
    const runtime = ManagedRuntime.make(DatabaseLive);
    const authContext = await auth.$context;

    const now = new Date();
    /** A signed-in user, as an RPC request from their app arrives. */
    const addUser = async () => {
      const id = `disconnect-test-${crypto.randomUUID()}`;
      const testUser = {
        createdAt: now,
        email: `${id}@example.com`,
        emailVerified: true,
        id,
        name: "Disconnect test",
        updatedAt: now,
      };
      await db.insert(user).values(testUser);
      const { token } = await authContext.internalAdapter.createSession(id);
      const signature = await makeSignature(token, authContext.secret);
      // The handler uses only the database from this runtime.
      const context = {
        "effect/context": await runtime.context(),
        headers: new Headers({
          cookie: `${authContext.authCookies.sessionToken.name}=${token}.${signature}`,
        }),
        user: testUser,
      } as import("../../context").Context;
      return { context, id };
    };
    const owner = await addUser();
    const other = await addUser();

    /** Links an account, as the OAuth callback does; its hook connects it. */
    const link = async (providerId: "google" | "whoop") => {
      const { id } = await authContext.internalAdapter.createAccount({
        accessToken: `${providerId}-access-token`,
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        accountId: `${providerId}-${owner.id}`,
        providerId,
        refreshToken: `${providerId}-refresh-token`,
        userId: owner.id,
      });
      return id;
    };
    const googleAccountId = await link("google");
    const whoopAccountId = await link("whoop");
    await call(pluginsRouter.connect, { pluginId: "apple-health" }, owner);

    const connections = () =>
      db
        .select()
        .from(connectionTable)
        .where(eq(connectionTable.userId, owner.id));
    const connectionOf = async (pluginId: string) => {
      const connection = (await connections()).find(
        (row) => row.pluginId === pluginId
      );
      if (!connection) {
        throw new Error(`No ${pluginId} connection`);
      }
      return connection;
    };
    const accountIds = async () =>
      (
        await db
          .select({ id: account.id })
          .from(account)
          .where(eq(account.userId, owner.id))
      ).map(({ id }) => id);
    const disconnect = (
      { context }: typeof owner,
      connection: { id: string }
    ) =>
      call(
        pluginsRouter.disconnect,
        { connectionId: connection.id },
        { context }
      );

    try {
      const google = await connectionOf("google-calendar");
      const whoop = await connectionOf("whoop");
      const phone = await connectionOf("apple-health");
      expect(whoop.accountId).toBe(whoopAccountId);
      expect(phone.accountId).toBeNull();
      await db.insert(dayMetricTable).values(
        [whoop, phone].map((connection) => ({
          connectionId: connection.id,
          date: "2026-11-28",
          metric: "steps" as const,
          value: 9000,
        }))
      );

      // Another user's request changes nothing, and tells no provider.
      await disconnect(other, whoop);
      await disconnect(other, phone);
      expect(await connections()).toHaveLength(3);
      expect(await accountIds()).toHaveLength(2);
      expect(whoopCalls()).toEqual([]);
      expect(published).toEqual([
        JSON.stringify({ payload: {}, type: "days" }),
        JSON.stringify({ payload: {}, type: "days" }),
        JSON.stringify({ payload: {}, type: "days" }),
      ]);

      // The only account the owner can sign in with stays, with the reason.
      const refused = await disconnect(owner, google).catch(
        (error: unknown) => error
      );
      expect(refused).toMatchObject({
        publicError: {
          code: "BAD_REQUEST",
          message: expect.stringContaining(
            "the only account you can sign in with"
          ),
        },
      });
      expect(await accountIds()).toContain(googleAccountId);

      // An account's connection: the plugin's cleanup runs with the
      // account's token, then the account, the connection and its data go.
      await disconnect(owner, whoop);
      expect(whoopCalls()).toEqual([
        {
          authorization: "Bearer whoop-access-token",
          request: "DELETE https://api.prod.whoop.com/developer/v2/user/access",
        },
      ]);
      expect(await accountIds()).toEqual([googleAccountId]);

      // The phone's connection has no account: only its rows go.
      await disconnect(owner, phone);
      expect(await connections()).toMatchObject([{ id: google.id }]);
      expect(await accountIds()).toEqual([googleAccountId]);
      expect(
        await db
          .select()
          .from(dayMetricTable)
          .where(inArray(dayMetricTable.connectionId, [whoop.id, phone.id]))
      ).toEqual([]);
      expect(published).toHaveLength(5);

      // Disconnecting what is already gone changes nothing.
      await disconnect(owner, whoop);
      expect(whoopCalls()).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      await db.delete(user).where(inArray(user.id, [owner.id, other.id]));
      await runtime.dispose();
    }
  });
});
