import { auth } from "@kompose/auth";
import { Database } from "@kompose/db";
import { account } from "@kompose/db/schema/auth";
import { connectionTable } from "@kompose/db/schema/connection";
import { implement } from "@orpc/server";
import { waitUntil } from "@vercel/functions";
import { APIError } from "better-auth/api";
import { and, asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { uuidv7 } from "uuidv7";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { globalRateLimit } from "../../ratelimit";
import { publishToUser } from "../../realtime/sync";
import { pluginsContract } from "./contract";
import { AccountNotUnlinkedError } from "./errors";

const os = implement(pluginsContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

/** A stored profile older than this is fetched again, after the reply. */
const PROFILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Asks the provider for the account's profile and stores it on the
 * connection. Returns the row as it is afterwards. A failed lookup keeps
 * what is stored.
 */
const refreshProfile = Effect.fn("Plugins.refreshProfile")(function* (
  connection: typeof connectionTable.$inferSelect & { accountId: string }
) {
  yield* Effect.annotateCurrentSpan("connectionId", connection.id);
  const db = yield* Database;
  const thisConnection = eq(connectionTable.id, connection.id);

  const info = yield* Effect.tryPromise(() =>
    auth.api.accountInfo({
      query: { accountId: connection.accountId, userId: connection.userId },
    })
  ).pipe(Effect.orElseSucceed(() => null));

  const profile = info?.user;
  const [row] = profile
    ? yield* db
        .update(connectionTable)
        .set({
          email: profile.email ?? null,
          image: profile.image ?? null,
          name: profile.name ?? null,
          profileUpdatedAt: new Date().toISOString(),
        })
        .where(thisConnection)
        .returning()
        .pipe(Effect.orDie)
    : // A lookup that finds the grant revoked marks the connection
      // `needs-reauth`; read it so Settings offers Reconnect right away.
      yield* db
        .select()
        .from(connectionTable)
        .where(thisConnection)
        .pipe(Effect.orDie);
  return row ?? connection;
});

/** A plugin the phone feeds has no account, and so no profile to fetch. */
const hasAccount = <Connection extends { accountId: string | null }>(
  connection: Connection
): connection is Connection & { accountId: string } =>
  connection.accountId !== null;

export const pluginsRouter = os.router({
  connect: os.connect.effect(function* ({ context, input }) {
    const db = yield* Database;
    yield* db
      .insert(connectionTable)
      .values({
        id: uuidv7(),
        pluginId: input.pluginId,
        userId: context.user.id,
      })
      .onConflictDoNothing()
      .pipe(Effect.orDie);
    yield* publishToUser(context.user.id, { payload: {}, type: "days" });
    return null;
  }),

  connections: os.connections.effect(function* ({ context }) {
    const db = yield* Database;
    const stored = yield* db
      .select({
        connection: connectionTable,
        providerAccountId: account.accountId,
      })
      .from(connectionTable)
      .leftJoin(account, eq(account.id, connectionTable.accountId))
      .where(eq(connectionTable.userId, context.user.id))
      .orderBy(asc(connectionTable.createdAt))
      .pipe(Effect.orDie);

    // A connection listed for the first time has no profile yet. Fetch it
    // now, once; every later read answers from the row. Only an `active`
    // connection is asked: a `needs-reauth` one has no usable token until
    // the user reconnects it.
    const connections = yield* Effect.forEach(
      stored,
      ({ connection, providerAccountId }) =>
        (hasAccount(connection) &&
        connection.status === "active" &&
        connection.profileUpdatedAt === null
          ? refreshProfile(connection)
          : Effect.succeed(connection)
        ).pipe(Effect.map((listed) => ({ ...listed, providerAccountId }))),
      { concurrency: "unbounded" }
    );

    const staleBefore = Date.now() - PROFILE_MAX_AGE_MS;
    const stale = connections
      .filter(hasAccount)
      .filter(
        ({ profileUpdatedAt, status }) =>
          status === "active" &&
          profileUpdatedAt !== null &&
          Date.parse(profileUpdatedAt) < staleBefore
      );
    if (stale.length > 0) {
      // Answer with the stored profiles and refresh after the reply. Two
      // requests may refresh the same profile; both write the same values.
      waitUntil(
        Effect.runPromiseWith(context["effect/context"])(
          Effect.forEach(stale, refreshProfile, {
            concurrency: "unbounded",
            discard: true,
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("PLUGIN_PROFILE_REFRESH_FAILED", { cause })
            ),
            // Its own trace, flushed like a webhook's work (telemetry.ts).
            Effect.withSpan("Plugins.refreshProfiles", {
              kind: "consumer",
              root: true,
            })
          )
        )
      );
    }

    return connections.map(
      ({
        email,
        id,
        image,
        name,
        pluginId,
        providerAccountId,
        status,
        syncedAt,
      }) => ({
        email: email ?? "",
        id,
        image,
        name: name ?? "",
        pluginId,
        providerAccountId,
        status,
        // Stored as UTC without a zone, which a client would read as local.
        syncedAt:
          syncedAt === null
            ? null
            : new Date(`${syncedAt.replace(" ", "T")}Z`).toISOString(),
      })
    );
  }),

  disconnect: os.disconnect.effect(function* ({ context, input }) {
    const db = yield* Database;
    const userId = context.user.id;
    const thisConnection = and(
      eq(connectionTable.id, input.connectionId),
      eq(connectionTable.userId, userId)
    );
    const [connection] = yield* db
      .select({ accountId: connectionTable.accountId })
      .from(connectionTable)
      .where(thisConnection)
      .pipe(Effect.orDie);
    const accountId = connection?.accountId;
    // The connection, and the rows the plugin wrote, go with it (cascade).
    if (accountId) {
      // Better Auth's own unlink: it keeps the user's last sign-in account,
      // and its delete hook runs the plugin's unlink cleanup first.
      yield* Effect.tryPromise(() =>
        auth.api.unlinkAccount({
          body: { accountId },
          headers: context.headers,
          // Leave extending the session to /get-session, as createContext does.
          query: { disableRefresh: true },
        })
      ).pipe(
        Effect.catch(({ cause }) =>
          cause instanceof APIError && cause.status === "BAD_REQUEST"
            ? Effect.fail(
                new AccountNotUnlinkedError({ message: cause.message })
              )
            : Effect.die(cause)
        )
      );
    } else {
      yield* db
        .delete(connectionTable)
        .where(thisConnection)
        .pipe(Effect.orDie);
    }
    yield* publishToUser(userId, { payload: {}, type: "days" });
    return null;
  }),
});
