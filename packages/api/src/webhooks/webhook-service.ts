import { auth } from "@kompose/auth";
import { Database } from "@kompose/db";
import { account } from "@kompose/db/schema/auth";
import { webhookSubscriptionTable as subscriptions } from "@kompose/db/schema/webhook-subscription";
import {
  GoogleCalendar,
  makeGoogleCalendarService,
} from "@kompose/google-cal/client";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import type { LinkedAccount } from "../lib/linked-account";
import { GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID } from "../realtime/events";
import { publishToUser } from "../realtime/sync";
import { GoogleCalendarCacheService } from "../routers/google-cal/cache";
import {
  formatUnknownCause,
  WebhookAuthError,
  WebhookRepositoryError,
} from "./errors";
import { GOOGLE_PROVIDER } from "./google-cal/constants";
import type { Watch } from "./google-cal/webhook-service";
import {
  deactivateEventsWatch,
  isFresh,
  listCalendarIds,
  renewWatch,
} from "./google-cal/webhook-service";

/** The `X-Goog-*` headers of a push notification, already checked. */
interface GoogleChannelNotification {
  channelId: string;
  resourceId: string;
  resourceState: string | null;
}

interface AccountWatches {
  activeEvents: { id: string; resourceId: string; calendarId: string }[];
  events: Map<string, Watch>;
  link: LinkedAccount;
  list?: Watch;
}

function latest(current: Watch | undefined, next: Watch) {
  return current && Date.parse(current.updatedAt) > Date.parse(next.updatedAt)
    ? current
    : next;
}

const loadAccountWatches = (params: { accountId?: string; userId: string }) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const rows = yield* db
      .select({
        account: { accountId: account.accountId, id: account.id },
        subscription: {
          active: subscriptions.active,
          config: subscriptions.config,
          expiresAt: subscriptions.expiresAt,
          id: subscriptions.id,
          updatedAt: subscriptions.updatedAt,
        },
      })
      .from(account)
      .leftJoin(
        subscriptions,
        and(
          eq(subscriptions.accountId, account.id),
          eq(subscriptions.userId, account.userId),
          eq(subscriptions.provider, account.providerId)
        )
      )
      .where(
        and(
          eq(account.userId, params.userId),
          eq(account.providerId, GOOGLE_PROVIDER),
          params.accountId === undefined
            ? undefined
            : eq(account.id, params.accountId)
        )
      );

    const accounts = new Map<string, AccountWatches>();
    for (const { account: linked, subscription: watch } of rows) {
      let watches = accounts.get(linked.id);
      if (!watches) {
        watches = {
          link: {
            ...linked,
            providerId: GOOGLE_PROVIDER,
            userId: params.userId,
          },
          events: new Map(),
          activeEvents: [],
        };
        accounts.set(linked.id, watches);
      }
      if (!watch) {
        continue;
      }
      if (watch.config.type === "google-calendar-list") {
        watches.list = latest(watches.list, watch);
      } else if (watch.config.type === "google-calendar-events") {
        const { calendarId, resourceId } = watch.config;
        const { events, activeEvents } = watches;
        events.set(calendarId, latest(events.get(calendarId), watch));
        // A removed calendar can have several channels to stop.
        if (watch.active) {
          activeEvents.push({ calendarId, resourceId, id: watch.id });
        }
      }
    }
    return [...accounts.values()];
  });

const createGoogleClient = Effect.fn("WebhookService.createGoogleClient")(
  function* ({ id: accountId, userId }: LinkedAccount) {
    yield* Effect.annotateCurrentSpan({ accountId, userId });
    const result = yield* Effect.tryPromise({
      catch: (cause) =>
        new WebhookAuthError({
          accountId,
          message: formatUnknownCause(cause),
        }),
      try: () => auth.api.getAccessToken({ body: { accountId, userId } }),
    });
    if (!result.accessToken) {
      return yield* new WebhookAuthError({
        accountId,
        message: "No access token available",
      });
    }
    return makeGoogleCalendarService(result.accessToken);
  }
);

const ensureAccountWebhooks = Effect.fn("WebhookService.ensureAccountWebhooks")(
  function* ({ link, list, events, activeEvents }: AccountWatches) {
    yield* Effect.annotateCurrentSpan({
      accountId: link.id,
      userId: link.userId,
    });
    const client = yield* createGoogleClient(link);
    yield* Effect.gen(function* () {
      const calendarIds = yield* listCalendarIds();
      const current = new Set(calendarIds);
      yield* Effect.all(
        [
          renewWatch(link, { type: "google-calendar-list" }, list),
          ...calendarIds.map((calendarId) =>
            renewWatch(
              link,
              { type: "google-calendar-events", calendarId },
              events.get(calendarId)
            )
          ),
          ...activeEvents
            .filter((watch) => !current.has(watch.calendarId))
            .map(deactivateEventsWatch),
        ],
        { concurrency: "unbounded", discard: true }
      );
    }).pipe(Effect.provideService(GoogleCalendar, client));
  }
);

// A failed account must not interrupt the other renewals.
const ensureAccounts = (accounts: AccountWatches[]) =>
  Effect.forEach(
    accounts,
    (watches) =>
      ensureAccountWebhooks(watches).pipe(
        Effect.catch((error) =>
          Effect.logWarning("WEBHOOK_ACCOUNT_SETUP_FAILED", {
            accountId: watches.link.id,
            error,
          })
        )
      ),
    { concurrency: "unbounded", discard: true }
  );

export const renewDueWatches = Effect.fn("WebhookService.renewDueWatches")(
  function* (userId: string) {
    yield* Effect.annotateCurrentSpan("userId", userId);
    const accounts = yield* loadAccountWatches({ userId });
    // An inactive event watch beside a fresh list means a removed calendar.
    const due = accounts.filter(
      ({ list, events }) =>
        !isFresh(list) ||
        [...events.values()].some((watch) => watch.active && !isFresh(watch))
    );
    yield* Effect.annotateCurrentSpan("dueAccounts", due.length);
    yield* ensureAccounts(due);
  }
);

// A list notification can mean a new calendar, even when every stored watch is fresh.
const refreshAccount = Effect.fn("WebhookService.refreshAccount")(
  function* (params: { userId: string; accountId: string }) {
    yield* Effect.annotateCurrentSpan(params);
    const accounts = yield* loadAccountWatches(params);
    yield* ensureAccounts(accounts);
  }
);

export const handleGoogleNotification = Effect.fn(
  "WebhookService.handleGoogleNotification"
)(function* ({
  channelId,
  resourceId,
  resourceState,
}: GoogleChannelNotification) {
  yield* Effect.annotateCurrentSpan({
    channelId,
    resourceId,
    ...(resourceState && { resourceState }),
  });
  const db = yield* Database;
  const [subscription] = yield* db
    .select({
      accountId: subscriptions.accountId,
      providerAccountId: subscriptions.providerAccountId,
      userId: subscriptions.userId,
      config: subscriptions.config,
    })
    .from(subscriptions)
    .where(
      and(eq(subscriptions.id, channelId), eq(subscriptions.active, true))
    );
  if (!subscription) {
    return yield* new WebhookRepositoryError({
      message: "No active subscription found",
      operation: "find-active-sub-by-id",
    });
  }
  const { accountId, providerAccountId, userId, config } = subscription;
  if (config.resourceId !== resourceId) {
    return yield* Effect.log("WEBHOOK_STALE_RESOURCE_SKIPPED", {
      accountId,
      actualResourceId: resourceId,
      expectedResourceId: config.resourceId,
      userId,
    });
  }
  yield* db
    .update(subscriptions)
    .set({ lastNotifiedAt: new Date().toISOString() })
    .where(eq(subscriptions.id, channelId));
  if (!resourceState || resourceState === "sync") {
    return yield* Effect.log("WEBHOOK_SYNC_NOTIFICATION_ACKNOWLEDGED", {
      accountId,
      userId,
    });
  }
  const cache = yield* GoogleCalendarCacheService;
  const fields = { accountId, providerAccountId, userId };
  let calendarId: string;
  if (config.type === "google-calendar-list") {
    calendarId = GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID;
    yield* Effect.log("WEBHOOK_CALENDAR_LIST_CHANGED", fields);
    yield* cache.invalidateCalendars(userId, accountId);
  } else if (config.type === "google-calendar-events") {
    calendarId = config.calendarId;
    yield* Effect.log("WEBHOOK_CALENDAR_EVENTS_CHANGED", {
      ...fields,
      calendarId,
    });
    yield* cache.invalidateAllEvents(userId, accountId, calendarId);
  } else {
    return;
  }

  // Cache keys use the local account ID. Clients use Google's ID.
  yield* publishToUser(userId, {
    payload: { accountId: providerAccountId, calendarId },
    type: "google-calendar",
  });
  if (config.type === "google-calendar-list") {
    yield* refreshAccount({ accountId, userId });
  }
});
