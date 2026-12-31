import { auth } from "@kompose/auth";
import { Database } from "@kompose/db";
import { account } from "@kompose/db/schema/auth";
import { connectionTable } from "@kompose/db/schema/connection";
import { waitUntil } from "@vercel/functions";
import { APIError } from "better-auth/api";
import { and, asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { authed } from "../..";
import { publishToUser } from "../../realtime/sync";

const os = authed.plugins;

/** A stored profile older than this is fetched again, after the reply. */
const PROFILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const connectionColumns = {
  accountId: connectionTable.accountId,
  email: connectionTable.email,
  id: connectionTable.id,
  image: connectionTable.image,
  name: connectionTable.name,
  pluginId: connectionTable.pluginId,
  profileUpdatedAt: connectionTable.profileUpdatedAt,
  status: connectionTable.status,
  syncedAt: connectionTable.syncedAt,
  userId: connectionTable.userId,
};
type ListedConnection = Pick<
  typeof connectionTable.$inferSelect,
  keyof typeof connectionColumns
>;

/**
 * Asks the provider for the account's profile and stores it on the
 * connection. Returns the row as it is afterwards. A failed lookup keeps
 * what is stored.
 */
const refreshProfile = Effect.fn("Plugins.refreshProfile")(function* (
  connection: ListedConnection & { accountId: string }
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
          profileUpdatedAt: Temporal.Now.instant(),
        })
        .where(thisConnection)
        .returning(connectionColumns)
        .pipe(Effect.orDie)
    : // A lookup that finds the grant revoked marks the connection
      // `needs-reauth`; read it so Settings offers Reconnect right away.
      yield* db
        .select(connectionColumns)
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

export const pluginsRouter = {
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
        connection: connectionColumns,
        providerAccountId: account.accountId,
      })
      .from(connectionTable)
      .leftJoin(account, eq(account.id, connectionTable.accountId))
      .where(eq(connectionTable.userId, context.user.id))
      .orderBy(asc(connectionTable.createdAt))
      .pipe(Effect.orDie);

    // Reads of an active account wait for its first successful profile lookup.
    // A `needs-reauth` account has no usable token until the user reconnects it.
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
          profileUpdatedAt.epochMilliseconds < staleBefore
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
        syncedAt,
      })
    );
  }),

  disconnect: os.disconnect.effect(function* ({ context, errors, input }) {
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
          // Better Auth wrote this message for the user.
          cause instanceof APIError && cause.status === "BAD_REQUEST"
            ? Effect.fail(errors.BAD_REQUEST({ cause, message: cause.message }))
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
};
