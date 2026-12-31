import { clientHost } from "@kompose/auth/mcp";
import { Database } from "@kompose/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "@kompose/db/schema/auth";
import { and, desc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { authed } from "../..";

const os = authed.agents;

export const agentsRouter = {
  list: os.list.effect(function* ({ context }) {
    const db = yield* Database;
    const rows = yield* db
      .select({
        clientId: oauthClient.clientId,
        createdAt: oauthConsent.createdAt,
        icon: oauthClient.icon,
        name: oauthClient.name,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, context.user.id))
      .orderBy(desc(oauthConsent.createdAt))
      .pipe(Effect.orDie);
    return rows.map(({ clientId, createdAt, icon, name }) => ({
      clientId,
      connectedAt: createdAt.toISOString(),
      icon,
      name: name ?? clientHost(clientId) ?? clientId,
    }));
  }),

  /**
   * Cuts an agent off now: /api/mcp checks the consent on every request, and
   * without a refresh token the agent can't get a new access token.
   */
  revoke: os.revoke.effect(function* ({ input, context }) {
    const db = yield* Database;
    const userId = context.user.id;
    yield* db
      .transaction((tx) =>
        Effect.gen(function* () {
          yield* tx
            .delete(oauthConsent)
            .where(
              and(
                eq(oauthConsent.userId, userId),
                eq(oauthConsent.clientId, input.clientId)
              )
            );
          yield* tx
            .delete(oauthRefreshToken)
            .where(
              and(
                eq(oauthRefreshToken.userId, userId),
                eq(oauthRefreshToken.clientId, input.clientId)
              )
            );
          yield* tx
            .delete(oauthAccessToken)
            .where(
              and(
                eq(oauthAccessToken.userId, userId),
                eq(oauthAccessToken.clientId, input.clientId)
              )
            );
        })
      )
      .pipe(Effect.orDie);
    return null;
  }),
};
