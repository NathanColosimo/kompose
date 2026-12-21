import { Database } from "@kompose/db";
import type {
  WebhookSubscriptionConfigBase,
  WebhookSubscriptionInsert,
  WebhookSubscriptionSelect,
} from "@kompose/db/schema/webhook-subscription";
import { webhookSubscriptionTable as subscriptions } from "@kompose/db/schema/webhook-subscription";
import { env } from "@kompose/env";
import { GoogleCalendar } from "@kompose/google-cal/client";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type { LinkedAccount } from "../../lib/linked-account";
import {
  formatUnknownCause,
  WebhookProviderError,
  WebhookValidationError,
} from "../errors";
import {
  GOOGLE_CHANNEL_TTL_MS,
  GOOGLE_PROVIDER,
  GOOGLE_RENEWAL_BUFFER_MS,
  GOOGLE_WEBHOOK_CALLBACK_URL,
  isGoogleHolidayCalendarId,
} from "./constants";

export type WatchAccount = Pick<LinkedAccount, "id" | "accountId" | "userId">;

export type Watch = Pick<
  WebhookSubscriptionSelect,
  "active" | "config" | "expiresAt" | "id" | "updatedAt"
>;

export function isFresh(watch: Watch | undefined) {
  return (
    watch?.active === true &&
    watch.expiresAt !== null &&
    watch.expiresAt.epochMilliseconds > Date.now() + GOOGLE_RENEWAL_BUFFER_MS
  );
}

/** Require HTTPS and reject localhost/127.0.0.1; this isn't a public-address check. */
function validateCallbackUrl() {
  const callbackHost = new URL(GOOGLE_WEBHOOK_CALLBACK_URL).hostname;
  if (
    !GOOGLE_WEBHOOK_CALLBACK_URL.startsWith("https://") ||
    callbackHost === "localhost" ||
    callbackHost === "127.0.0.1"
  ) {
    return Effect.fail(
      new WebhookValidationError({
        message: `Invalid Google webhook callback URL "${GOOGLE_WEBHOOK_CALLBACK_URL}". Set NEXT_PUBLIC_WEB_URL to a public HTTPS URL.`,
      })
    );
  }
  return Effect.void;
}

/** Fall back to our requested TTL if Google omits a usable expiration. */
function computeExpiresAt(channelExpiration?: string) {
  const expiresMs = Number(channelExpiration);

  return Temporal.Instant.fromEpochMilliseconds(
    Number.isFinite(expiresMs) && expiresMs > 0
      ? expiresMs
      : Date.now() + GOOGLE_CHANNEL_TTL_MS
  );
}

function toProviderError(operation: string) {
  return (cause: unknown) =>
    new WebhookProviderError({
      message: formatUnknownCause(cause),
      operation,
      provider: GOOGLE_PROVIDER,
    });
}

/** Stop a watch channel. Best effort: a failure is ignored (it still shows on the span). */
const stopWatch = (params: {
  id: string;
  operation: string;
  resourceId: string;
}) =>
  Effect.gen(function* () {
    const client = yield* GoogleCalendar;
    yield* client.stopWatch({
      channelId: params.id,
      resourceId: params.resourceId,
    });
  }).pipe(
    Effect.withSpan("GoogleCalendarWebhookService.stopWatch", {
      attributes: {
        operation: params.operation,
        resourceId: params.resourceId,
        subscriptionId: params.id,
      },
    }),
    Effect.ignore
  );

export const listCalendarIds = Effect.fn(
  "GoogleCalendarWebhookService.listCalendarIds"
)(function* () {
  const client = yield* GoogleCalendar;
  const ids = yield* client
    .listCalendarIds()
    .pipe(
      Effect.mapError(toProviderError("google-calendar-events-list-calendars"))
    );
  return ids.filter((id) => !isGoogleHolidayCalendarId(id));
});

/** A removed calendar can still have multiple live channels. */
export const deactivateEventsWatch = Effect.fn(
  "GoogleCalendarWebhookService.deactivateEventsWatch"
)(function* ({
  id,
  resourceId,
  calendarId,
}: {
  id: string;
  resourceId: string;
  calendarId: string;
}) {
  yield* Effect.annotateCurrentSpan({ subscriptionId: id, calendarId });
  yield* stopWatch({
    id,
    resourceId,
    operation: "google-calendar-events-stop-watch",
  });
  const db = yield* Database;
  yield* db
    .update(subscriptions)
    .set({ active: false })
    .where(eq(subscriptions.id, id));
});

/** Save a replacement before stopping the old channel. */
export function renewWatch(
  link: WatchAccount,
  target: WebhookSubscriptionConfigBase,
  existing?: Watch
) {
  const list = target.type === "google-calendar-list";
  const operation = `${target.type}-stop-watch`;
  return Effect.gen(function* () {
    if (isFresh(existing)) {
      return;
    }
    yield* validateCallbackUrl();
    const client = yield* GoogleCalendar;
    const subId = uuidv7();
    const input = {
      address: GOOGLE_WEBHOOK_CALLBACK_URL,
      expiration: String(Date.now() + GOOGLE_CHANNEL_TTL_MS),
      id: subId,
      token: env.GOOGLE_WEBHOOK_TOKEN,
    };
    const request = list
      ? client.watchCalendarList(input)
      : client.watchCalendarEvents(target.calendarId, input);
    const channel = yield* request.pipe(
      Effect.catchTag("GoogleApiError", (error) => {
        // GoogleApiError keeps Google's message only on its cause.
        const message = formatUnknownCause(error.cause);
        const unsupported =
          message.includes("pushNotSupportedForRequestedResource") ||
          message.includes(
            "Push notifications are not supported by this resource."
          );
        if (list || !unsupported) {
          return Effect.fail(error);
        }
        return Effect.logWarning("GOOGLE_EVENTS_WEBHOOK_UNSUPPORTED", {
          accountId: link.id,
          calendarId: target.calendarId,
        });
      }),
      Effect.mapError(toProviderError(`${target.type}-watch`))
    );
    if (!channel) {
      return;
    }
    const { resourceId } = channel;
    const db = yield* Database;
    const values: WebhookSubscriptionInsert = {
      accountId: link.id,
      active: true,
      config: { ...target, resourceId },
      expiresAt: computeExpiresAt(channel.expiration),
      id: subId,
      provider: GOOGLE_PROVIDER,
      providerAccountId: link.accountId,
      userId: link.userId,
      webhookToken: env.GOOGLE_WEBHOOK_TOKEN,
    };
    const save = existing
      ? db
          .update(subscriptions)
          .set(values)
          .where(
            and(
              eq(subscriptions.id, existing.id),
              eq(subscriptions.active, existing.active)
            )
          )
          .returning({ id: subscriptions.id })
      : db
          .insert(subscriptions)
          .values(values)
          .returning({ id: subscriptions.id });
    const stopNew = stopWatch({ id: subId, operation, resourceId });
    const saved = yield* save.pipe(Effect.onError(() => stopNew));
    // Another renewal or unlink may already have replaced/deleted this row.
    if (saved.length === 0) {
      yield* stopNew;
      return;
    }
    if (existing?.active) {
      yield* stopWatch({
        id: existing.id,
        operation,
        resourceId: existing.config.resourceId,
      });
    }
  }).pipe(
    Effect.withSpan(
      list
        ? "GoogleCalendarWebhookService.refreshListWatch"
        : "GoogleCalendarWebhookService.refreshEventsWatch",
      {
        attributes: {
          accountId: link.id,
          userId: link.userId,
          ...(!list && { calendarId: target.calendarId }),
        },
      }
    )
  );
}
