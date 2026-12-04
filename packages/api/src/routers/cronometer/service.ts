import { auth } from "@kompose/auth";
import type {
  CronometerNutrition,
  CronometerSession,
} from "@kompose/cronometer/client";
import { readDay, signIn } from "@kompose/cronometer/client";
import type {
  CronometerApiError,
  CronometerSessionExpiredError,
} from "@kompose/cronometer/errors";
import { CronometerSignInError } from "@kompose/cronometer/errors";
import { Database } from "@kompose/db";
import { connectionTable } from "@kompose/db/schema/connection";
import type { DayMetric } from "@kompose/db/schema/day-metric";
import { dayMetricTable } from "@kompose/db/schema/day-metric";
import type { PluginId } from "@kompose/plugins";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import type { SQL } from "drizzle-orm";
import { and, between, eq, inArray, isNull, sql } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import type { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { z } from "zod";
import { publishToUser } from "../../realtime/sync";
import type { SyncedConnection } from "../days/history";
import {
  claimRecentSync,
  parseSyncedFrom,
  recentDays,
  syncMissingDays,
} from "../days/history";

const CRONOMETER_PLUGIN = "cronometer" satisfies PluginId;
/**
 * How many days of history a connection's first sync stores. Each day is a
 * request to Cronometer, and the first read of the calendar waits for them.
 */
const BACKFILL_DAYS = 30;
/** How many days are read from Cronometer at a time. */
const DAYS_AT_ONCE = 4;

/** Kompose's metrics for each nutrient, as eaten and as the day's target. */
const NUTRIENT_METRICS: {
  eaten: DayMetric;
  nutrient: keyof CronometerNutrition;
  target: DayMetric;
}[] = [
  {
    eaten: "carbohydrates_g",
    nutrient: "carbohydrates",
    target: "carbohydrates_target_g",
  },
  {
    eaten: "energy_eaten_kcal",
    nutrient: "energy",
    target: "energy_target_kcal",
  },
  { eaten: "fat_g", nutrient: "fat", target: "fat_target_g" },
  { eaten: "protein_g", nutrient: "protein", target: "protein_target_g" },
];

/**
 * What a connection signs in with, stored encrypted in
 * `connection.credential`. The session is what requests carry; the password
 * gets a new one when Cronometer ends it.
 */
const credentialSchema = z.object({
  password: z.string(),
  sessionKey: z.string(),
  userId: z.number(),
});

/** A Cronometer connection's row, as a sync reads it. */
type CronometerConnection = SyncedConnection &
  Pick<typeof connectionTable.$inferSelect, "credential" | "email">;

/**
 * Encrypts with the key Better Auth encrypts OAuth tokens with, so rotating
 * that key covers this too: the ciphertext names the key's version, and old
 * versions listed in `secrets` still decrypt.
 */
const encryptCredential = (credential: z.infer<typeof credentialSchema>) =>
  Effect.promise(async () =>
    symmetricEncrypt({
      data: JSON.stringify(credential),
      key: (await auth.$context).secretConfig,
    })
  );

/** Fails when the key that encrypted the credential has been retired. */
const decryptCredential = (credential: string | null) =>
  Effect.tryPromise(async () =>
    credentialSchema.parse(
      JSON.parse(
        await symmetricDecrypt({
          data: credential ?? "",
          key: (await auth.$context).secretConfig,
        })
      )
    )
  );

export class CronometerService extends Context.Service<CronometerService>()(
  "CronometerService",
  {
    make: Effect.sync(() => {
      const findConnections = Effect.fn("CronometerService.findConnections")(
        function* (where: SQL) {
          const db = yield* Database;
          const rows = yield* db
            .select({
              credential: connectionTable.credential,
              email: connectionTable.email,
              id: connectionTable.id,
              syncedFrom: connectionTable.syncedFrom,
            })
            .from(connectionTable)
            .where(
              and(
                eq(connectionTable.pluginId, CRONOMETER_PLUGIN),
                // One that lost access can't sign in until the user
                // reconnects, and Cronometer locks an account out after a
                // few refused sign-ins.
                eq(connectionTable.status, "active"),
                where
              )
            )
            .pipe(Effect.orDie);
          return rows.map(
            (row): CronometerConnection => ({
              ...row,
              syncedFrom: parseSyncedFrom(row.syncedFrom),
            })
          );
        }
      );

      /**
       * Signs in to Cronometer and stores the connection: a new one, or the
       * user's existing one with its new credential, active again.
       */
      const connect = Effect.fn("CronometerService.connect")(function* (
        userId: string,
        credentials: { email: string; password: string }
      ) {
        const session = yield* signIn(credentials);
        const signedIn = {
          credential: yield* encryptCredential({
            password: credentials.password,
            ...session,
          }),
          email: credentials.email,
          status: "active" as const,
        };
        const db = yield* Database;
        yield* db
          .insert(connectionTable)
          .values({
            ...signedIn,
            id: uuidv7(),
            pluginId: CRONOMETER_PLUGIN,
            userId,
          })
          .onConflictDoUpdate({
            set: signedIn,
            target: [connectionTable.userId, connectionTable.pluginId],
            targetWhere: isNull(connectionTable.accountId),
          })
          .pipe(Effect.orDie);
        yield* publishToUser(userId, { payload: {}, type: "days" });
      });

      /**
       * Runs `use` with the connection's session. When Cronometer has ended
       * the session, signs in again with the stored password, stores the new
       * session, and runs `use` once more. A connection whose password
       * Cronometer no longer accepts, or whose credential can't be read,
       * becomes `needs-reauth`.
       */
      const withSession = <A, R>(
        connection: CronometerConnection,
        use: (
          session: CronometerSession
        ) => Effect.Effect<
          A,
          CronometerApiError | CronometerSessionExpiredError,
          R
        >
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const thisConnection = eq(connectionTable.id, connection.id);
          const { password, ...session } = yield* decryptCredential(
            connection.credential
          ).pipe(
            Effect.tapError(() =>
              db
                .update(connectionTable)
                .set({ status: "needs-reauth" })
                .where(thisConnection)
                .pipe(Effect.orDie)
            )
          );
          // Holds the connection's row while it signs in, so syncs whose
          // session ended together sign in once: the others wait, then use
          // what the first one stored, a session or a refused password.
          const renew = db.transaction((tx) =>
            Effect.gen(function* () {
              const [stored] = yield* tx
                .select({
                  credential: connectionTable.credential,
                  status: connectionTable.status,
                })
                .from(connectionTable)
                .where(thisConnection)
                .for("update");
              if (stored?.status !== "active") {
                return new CronometerSignInError({
                  reason: "invalid-credentials",
                });
              }
              if (stored.credential !== connection.credential) {
                const { password: _, ...renewed } = yield* decryptCredential(
                  stored.credential
                );
                return renewed;
              }
              const renewed = yield* signIn({
                email: connection.email ?? "",
                password,
              }).pipe(
                // Returned, not failed, so the transaction commits it.
                Effect.catchTag("CronometerSignInError", (refused) =>
                  tx
                    .update(connectionTable)
                    .set({ status: "needs-reauth" })
                    .where(thisConnection)
                    .pipe(Effect.as(refused))
                )
              );
              if (renewed instanceof CronometerSignInError) {
                return renewed;
              }
              yield* tx
                .update(connectionTable)
                .set({
                  credential: yield* encryptCredential({
                    password,
                    ...renewed,
                  }),
                })
                .where(thisConnection);
              return renewed;
            })
          );
          return yield* use(session).pipe(
            Effect.catchTag("CronometerSessionExpiredError", () =>
              Effect.gen(function* () {
                const renewed = yield* renew.pipe(
                  Effect.catchTag("SqlError", Effect.die)
                );
                if (renewed instanceof CronometerSignInError) {
                  return yield* renewed;
                }
                return yield* use(renewed);
              })
            )
          );
        });

      /**
       * Reads a connection's days from Cronometer and stores them in place
       * of what was stored for those days, so a day the user emptied goes.
       */
      const sync = Effect.fn("CronometerService.sync")(function* (
        connection: CronometerConnection,
        startDate: Temporal.PlainDate,
        endDate: Temporal.PlainDate
      ) {
        yield* Effect.annotateCurrentSpan("connectionId", connection.id);
        yield* Effect.annotateCurrentSpan("startDate", startDate.toString());
        yield* Effect.annotateCurrentSpan("endDate", endDate.toString());

        const days = Array.from(
          { length: startDate.until(endDate).days + 1 },
          (_, index) => startDate.add({ days: index })
        );
        const read = yield* withSession(connection, (session) =>
          Effect.forEach(
            days,
            (date) =>
              readDay(session, date).pipe(Effect.map((day) => ({ date, day }))),
            { concurrency: DAYS_AT_ONCE }
          )
        );
        const metrics = read.flatMap(({ date, day }) => {
          if (day === null) {
            return [];
          }
          const row = (metric: DayMetric, value: number) => ({
            connectionId: connection.id,
            date: date.toString(),
            metric,
            value,
          });
          return NUTRIENT_METRICS.flatMap(({ eaten, nutrient, target }) => [
            row(eaten, day.eaten[nutrient]),
            row(target, day.target[nutrient]),
          ]);
        });

        const db = yield* Database;
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              yield* tx
                .delete(dayMetricTable)
                .where(
                  and(
                    eq(dayMetricTable.connectionId, connection.id),
                    between(
                      dayMetricTable.date,
                      startDate.toString(),
                      endDate.toString()
                    )
                  )
                );
              // A read and a client connecting can sync the same days at
              // once, so the write is an upsert.
              if (metrics.length > 0) {
                yield* tx
                  .insert(dayMetricTable)
                  .values(metrics)
                  .onConflictDoUpdate({
                    set: { value: sql`excluded.value` },
                    target: [
                      dayMetricTable.connectionId,
                      dayMetricTable.date,
                      dayMetricTable.metric,
                    ],
                  });
              }
            })
          )
          .pipe(Effect.orDie);
      });

      /** Stores the days of a read that the user's connection never synced. */
      const syncMissing = Effect.fn("CronometerService.syncMissing")(function* (
        userId: string,
        startDate: Temporal.PlainDate,
        endDate: Temporal.PlainDate
      ) {
        const connections = yield* findConnections(
          eq(connectionTable.userId, userId)
        );
        yield* Effect.forEach(
          connections,
          (connection) =>
            syncMissingDays({
              backfillDays: BACKFILL_DAYS,
              connection,
              endDate,
              startDate,
              sync: (start, end) => sync(connection, start, end),
            }),
          { discard: true }
        );
      });

      /**
       * Reads a user's last few days again when one of their clients
       * connects, and tells the clients to refetch. Cronometer sends nothing
       * when the diary changes, so this is how a new entry arrives.
       */
      const syncRecent = Effect.fn("CronometerService.syncRecent")(function* (
        userId: string
      ) {
        yield* Effect.annotateCurrentSpan("userId", userId);
        const claimed = yield* claimRecentSync(userId, CRONOMETER_PLUGIN);
        if (claimed.length === 0) {
          return;
        }

        const connections = yield* findConnections(
          inArray(connectionTable.id, claimed)
        );
        const { endDate, startDate } = recentDays();
        yield* Effect.forEach(
          connections,
          (connection) => sync(connection, startDate, endDate),
          { discard: true }
        );
        yield* publishToUser(userId, { payload: {}, type: "days" });
      });

      return { connect, syncMissing, syncRecent };
    }),
  }
) {
  static readonly layer = Layer.effect(this, this.make);
}
