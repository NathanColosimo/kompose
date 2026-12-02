import { Effect } from "effect";
import z from "zod";
import {
  CronometerApiError,
  CronometerSessionExpiredError,
  CronometerSignInError,
} from "./errors";

/**
 * Cronometer has no public API. This is the one its phone app calls, as the
 * open-source cronometer-api-mcp project worked it out, so every request
 * says it comes from that app. Cronometer can change it without notice.
 */
const API_BASE_URL = "https://mobile.cronometer.com";
const APP = { api: 3, build: "2807", flavour: "free", os: "Android" };
const REQUEST_TIMEOUT_MS = 15_000;
const HEADERS = {
  "content-type": "text/plain; charset=utf-8",
  "user-agent": "Dart/3.9 (dart:io)",
};

/**
 * Cronometer answers a refused request with HTTP 200 and this body. It has
 * no error codes: `error` is a sentence, and the only way to tell failures
 * apart.
 */
const failureSchema = z.object({
  error: z.string().catch(""),
  result: z.enum(["FAIL", "FAILURE"]),
});
const EXPIRED_SESSION = "Authentication Failed";
const WRONG_PASSWORD = "Invalid email or password";
const TWO_FACTOR_REQUIRED = "TOTP_CODE_REQUIRED";

const sessionSchema = z.object({
  /** The Cronometer user's ID. */
  id: z.number().int(),
  sessionKey: z.string().min(1),
});

/** A day's diary. A food the user logged is a `Serving`. */
const diarySchema = z.object({
  diary: z.array(
    z.object({
      servingId: z.union([z.string(), z.number()]).optional(),
      type: z.string(),
    })
  ),
});

/**
 * Totals for a set of servings, in groups. The "All Targets" group has every
 * nutrient the user tracks.
 */
const nutritionScoresSchema = z.object({
  scores: z.array(
    z.object({
      components: z
        .array(
          z.object({
            amount: z.number().nullish(),
            nutrientId: z.number().int(),
          })
        )
        .catch([]),
      title: z.string().catch(""),
    })
  ),
});

/** What signing in gives: the key every later request carries. */
export interface CronometerSession {
  sessionKey: string;
  userId: number;
}

/**
 * What the user ate in a day: kilocalories, and grams of the rest. A
 * nutrient the diary has no total for is absent.
 */
interface CronometerDay {
  carbohydrates?: number;
  energy?: number;
  fat?: number;
  protein?: number;
}

/**
 * Posts one request and reads its answer with `schema`. `refusal` names the
 * error for a reason Cronometer gives when it refuses; any other refusal is
 * a `CronometerApiError`.
 */
function post<T, E>(
  operation: string,
  path: string,
  body: Record<string, unknown>,
  schema: z.ZodType<T>,
  refusal: (reason: string) => E | undefined
): Effect.Effect<T, CronometerApiError | E> {
  return Effect.gen(function* () {
    const fail = (message: string, status: number | null, cause: unknown) =>
      new CronometerApiError({ cause, message, operation, status });

    const response = yield* Effect.tryPromise({
      catch: (cause) => fail(`Network error during ${operation}`, null, cause),
      try: () =>
        fetch(new URL(path, API_BASE_URL), {
          body: JSON.stringify({ ...body, lastSeen: 0 }),
          headers: HEADERS,
          method: "POST",
          // A sign-in holds the connection's row until Cronometer answers.
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }),
    });
    if (!response.ok) {
      return yield* fail(
        `Cronometer API error during ${operation}: ${response.status}`,
        response.status,
        // Not the body: a sign-in's answer carries the session key.
        null
      );
    }
    const text = yield* Effect.tryPromise({
      catch: (cause) =>
        fail(
          `Failed to read the body during ${operation}`,
          response.status,
          cause
        ),
      try: () => response.text(),
    });
    const json = yield* Effect.try({
      catch: (cause) =>
        fail(
          `Failed to parse JSON during ${operation}`,
          response.status,
          cause
        ),
      try: (): unknown => JSON.parse(text),
    });

    const refused = failureSchema.safeParse(json);
    if (refused.success) {
      const error = refusal(refused.data.error);
      return yield* Effect.fail(
        error ??
          fail(
            `Cronometer refused ${operation}`,
            response.status,
            refused.data.error
          )
      );
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return yield* fail(
        `Schema validation failed during ${operation}`,
        response.status,
        z.flattenError(parsed.error)
      );
    }
    return parsed.data;
  });
}

/** Signs in with the user's own email and password. */
export function signIn(credentials: {
  email: string;
  password: string;
}): Effect.Effect<
  CronometerSession,
  CronometerApiError | CronometerSignInError
> {
  return post(
    "signIn",
    "/api/v2/login",
    {
      ...credentials,
      auth: { ...APP, token: null, userId: null },
      build: "4.48.2 b2807-a",
      config: { call_version: 2 },
      device: "Android 14 (SDK 34), Google Pixel 6 Pro",
      features: {},
      firebaseToken: "",
      // Null on purpose: a time zone here replaces the one on the
      // Cronometer account.
      timezone: null,
      userCode: null,
    },
    sessionSchema,
    (reason) => {
      if (reason === WRONG_PASSWORD) {
        return new CronometerSignInError({ reason: "invalid-credentials" });
      }
      if (reason === TWO_FACTOR_REQUIRED) {
        return new CronometerSignInError({ reason: "two-factor" });
      }
    }
  ).pipe(Effect.map(({ id, sessionKey }) => ({ sessionKey, userId: id })));
}

/** A request as a signed-in user. */
function postAs<T>(
  session: CronometerSession,
  operation: string,
  path: string,
  body: Record<string, unknown>,
  schema: z.ZodType<T>
): Effect.Effect<T, CronometerApiError | CronometerSessionExpiredError> {
  return post(
    operation,
    path,
    {
      ...body,
      auth: { ...APP, token: session.sessionKey, userId: session.userId },
      config: { call_version: 1 },
    },
    schema,
    (reason) =>
      reason === EXPIRED_SESSION
        ? new CronometerSessionExpiredError()
        : undefined
  );
}

/**
 * The totals of what the user logged on a day ("2026-12-01"), which takes
 * two requests: the day's diary, then the totals of its servings.
 */
export function readDay(
  session: CronometerSession,
  day: string
): Effect.Effect<
  CronometerDay,
  CronometerApiError | CronometerSessionExpiredError
> {
  return Effect.gen(function* () {
    // Cronometer writes days without leading zeros: "2026-12-1".
    const [year, month, date] = day.split("-").map(Number);
    const { diary } = yield* postAs(
      session,
      "readDiary",
      "/api/v2/get_diary",
      { day: `${year}-${month}-${date}` },
      diarySchema
    );
    const servingIds = diary.flatMap(({ servingId, type }) =>
      type === "Serving" && servingId !== undefined ? [servingId] : []
    );
    if (servingIds.length === 0) {
      return {};
    }

    const { scores } = yield* postAs(
      session,
      "readNutritionScores",
      "/api/v2/get_nutrition_scores",
      // The app sends these dates when it asks about servings by ID.
      {
        endDay: "1900-1-1",
        servingIds,
        startDay: "1900-1-1",
        supplements: "true",
      },
      nutritionScoresSchema
    );
    const amounts = new Map(
      scores
        .find(({ title }) => title === "All Targets")
        ?.components.map(({ amount, nutrientId }) => [nutrientId, amount])
    );
    // Cronometer's IDs for the nutrients.
    const total = (nutrientId: number) => amounts.get(nutrientId) ?? undefined;
    const totals: CronometerDay = {
      carbohydrates: total(205),
      energy: total(208),
      fat: total(204),
      protein: total(203),
    };
    // A day with food has totals. Read as none, its stored numbers would be
    // deleted.
    if (Object.values(totals).every((value) => value === undefined)) {
      return yield* new CronometerApiError({
        cause: scores.map(({ title }) => title),
        message: "No totals during readNutritionScores",
        operation: "readNutritionScores",
        status: null,
      });
    }
    return totals;
  });
}
