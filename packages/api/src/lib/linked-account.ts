import { auth } from "@kompose/auth";
import { Database } from "@kompose/db";
import { account } from "@kompose/db/schema/auth";
import type { PluginProvider } from "@kompose/plugins";
import { pluginProviderSchema } from "@kompose/plugins";
import { APIError } from "better-auth/api";
import { and, asc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

const PROVIDER_NAMES: Record<PluginProvider, string> = {
  google: "Google",
  whoop: "WHOOP",
};

/**
 * The user's provider account isn't linked, or Better Auth couldn't refresh
 * its access token (often a revoked grant). `message` is shown to the user.
 */
export class LinkedAccountError extends Schema.TaggedError<LinkedAccountError>()(
  "LinkedAccountError",
  {
    accountId: Schema.String,
    cause: Schema.Unknown,
    providerId: Schema.Literals(pluginProviderSchema.options),
  }
) {
  override get message() {
    const provider = PROVIDER_NAMES[this.providerId];
    return `Couldn't access your ${provider} account. If this keeps happening, reconnect it in Settings.`;
  }
}

/**
 * Resolve the provider account ID to a user-owned local `account.id` for
 * Better Auth. See documents/caching.md for the account ID invariant.
 * Missing or ambiguous rows yield LinkedAccountError;
 * unexpected failures, including database errors, are defects.
 */
export const getLinkedAccount = Effect.fn("getLinkedAccount")(
  function* (params: {
    accountId: string;
    providerId: PluginProvider;
    userId: string;
  }) {
    yield* Effect.annotateCurrentSpan("userId", params.userId);
    yield* Effect.annotateCurrentSpan("accountId", params.accountId);

    const db = yield* Database;
    const rows = yield* db
      .select({ id: account.id })
      .from(account)
      .where(
        and(
          eq(account.accountId, params.accountId),
          eq(account.providerId, params.providerId),
          eq(account.userId, params.userId)
        )
      )
      .limit(2)
      .pipe(Effect.orDie);

    const [row] = rows;
    if (!row || rows.length > 1) {
      return yield* new LinkedAccountError({
        accountId: params.accountId,
        cause: new Error(
          `Expected one linked account row, found ${rows.length}`
        ),
        providerId: params.providerId,
      });
    }

    return { ...params, id: row.id };
  }
);

export type LinkedAccount = Effect.Success<ReturnType<typeof getLinkedAccount>>;

/** The provider's IDs of the accounts the user has linked, oldest first. */
export const listLinkedAccountIds = Effect.fn("listLinkedAccountIds")(
  function* (params: { providerId: PluginProvider; userId: string }) {
    yield* Effect.annotateCurrentSpan("userId", params.userId);

    const db = yield* Database;
    const rows = yield* db
      .select({ accountId: account.accountId })
      .from(account)
      .where(
        and(
          eq(account.providerId, params.providerId),
          eq(account.userId, params.userId)
        )
      )
      .orderBy(asc(account.createdAt))
      .pipe(Effect.orDie);

    return rows.map((row) => row.accountId);
  }
);

/** Fetch a token for the exact linkage checked before the cache lookup. */
export const getLinkedAccessToken = Effect.fn("getLinkedAccessToken")(
  function* (link: LinkedAccount) {
    const fail = (cause: unknown) =>
      new LinkedAccountError({
        accountId: link.accountId,
        cause,
        providerId: link.providerId,
      });

    const { accessToken } = yield* Effect.tryPromise(() =>
      auth.api.getAccessToken({
        body: { accountId: link.id, userId: link.userId },
      })
    ).pipe(
      Effect.catch(({ cause }) =>
        cause instanceof APIError ? Effect.fail(fail(cause)) : Effect.die(cause)
      )
    );

    if (!accessToken) {
      return yield* fail(new Error("Better Auth returned no access token"));
    }
    return accessToken;
  }
);
