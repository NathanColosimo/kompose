# Services

## Architecture Overview

All backend services live in `packages/api/src/`. Routers are aggregated in `packages/api/src/routers/index.ts`:

```
appRouter
├── days        → Day metrics and activities from every plugin, and what a phone sends
├── googleCal   → Google Calendar CRUD
├── maps        → Google Places autocomplete
├── plugins     → The user's plugin connections
├── sync        → SSE realtime event stream
├── tags        → Tag CRUD
└── tasks       → Task CRUD (with recurrence)
```

Supporting systems sit alongside routers:

```
packages/api/src/
├── routers/          — oRPC router implementations
├── webhooks/         — Google Calendar push notification services
├── realtime/         — Redis pub/sub + SSE event iterator
├── ratelimit.ts      — Redis-backed rate limiters
├── telemetry.ts      — OpenTelemetry + Effect tracing setup
├── context.ts        — oRPC context (session/user from Better Auth)
└── index.ts          — `authed`, where every router starts (requireAuth, global rate limit)
```

---

## Task Service

### Files

| File | Purpose |
|------|---------|
| `routers/task/client.ts` | `TaskService` (Effect.Service) — business logic + recurrence |
| `routers/task/db.ts` | Database operations wrapped in `Effect.tryPromise` |
| `routers/task/errors.ts` | `Schema.TaggedError` error types |
| `routers/task/contract.ts` | oRPC contract with Temporal date/time codecs |
| `routers/task/router.ts` | oRPC handler implementations |

### TaskService

Uses `Effect.Service` with `accessors: true`. Each method is wrapped in `Effect.fn("TaskService.method")` for automatic tracing spans.

| Method | Purpose |
|--------|---------|
| `listTasks` | Fetch all tasks for a user (with tags) |
| `createTask` | Create a task, optionally with recurrence pattern |
| `updateTask` | Update a task — supports `"this"` and `"following"` scopes for recurring tasks |
| `deleteTask` | Delete a task — supports `"this"` and `"following"` scopes for recurring tasks |

Task completion is per occurrence: a `following` update applies other edits to the series but applies `status` only to the selected occurrence or its regenerated replacement. New later occurrences start as `todo`.

### Errors (`Schema.TaggedError`)

| Error | Meaning |
|-------|---------|
| `TaskNotFoundError` | Task not found by ID |
| `InvalidTaskError` | Invalid input (e.g. bad recurrence rule) |

### Router pattern

Handlers are Effect generators (`.effect(function* ...)` from `@orpc/effect`). Services come from the shared `appRuntime` through the oRPC context, so handlers never provide layers. A handler maps each failure it can have to an error its contract declares (see [Client errors](#client-errors)). Mutating operations publish a realtime `tasks` event. See [Effect ↔ oRPC bridge](#effect--orpc-bridge).

```ts
const os = authed.tasks;

list: os.list.effect(function* ({ context }) {
  const tasks = yield* TaskService.use((service) => service.listTasks(context.user.id));
  return tasks.map(normalizeTaskTags);
}),
```

---

## Link Parser Service

### Files

| File | Purpose |
|------|---------|
| `services/link-parser/service.ts` | `LinkParserService` (Effect.Service) — provider detection and metadata fetching |
| `services/link-parser/types.ts` | `LinkResolver` (`matches`, `resolve`) and `LinkParseError` |
| `services/link-parser/fetch.ts` | SSRF-checked fetch helpers every resolver uses |
| `services/link-parser/providers/*.ts` | One resolver per provider (Spotify, YouTube, Substack), and the Open Graph fallback |

### LinkParserService

Detects the provider from a URL and fetches metadata via provider APIs or scraping. Returns a `LinkMeta` object (Zod discriminated union on `provider`). Tasks store an array of these objects in a single `links` JSONB column.

| Provider | Source |
|----------|--------|
| Spotify | Spotify API (requires `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`) |
| YouTube | YouTube Data API (requires `YOUTUBE_API_KEY`) |
| Substack | Substack REST API (archive search + by-id) |
| unknown | Fallback when provider cannot be detected |

### Endpoint

- `tasks.parseLink` — accepts a single URL, returns parsed metadata (`LinkMeta`). Called per-URL by the client; the client assembles results into the task's `links` array.

Full details in [`link-parsing.md`](./link-parsing.md).

---

## Tag Service

### Files

| File | Purpose |
|------|---------|
| `routers/tag/client.ts` | `TagService` (Effect.Service) |
| `routers/tag/db.ts` | Database operations |
| `routers/tag/errors.ts` | `Schema.TaggedError` error types |
| `routers/tag/contract.ts` | oRPC contract with icon schema |
| `routers/tag/router.ts` | oRPC handler implementations |

### TagService

Same pattern as TaskService — `Effect.Service` with `accessors: true`, methods wrapped in `Effect.fn`.

| Method | Purpose |
|--------|---------|
| `listTags` | List all tags for a user |
| `createTag` | Create a tag (name + icon) |
| `updateTag` | Update tag name/icon |
| `deleteTag` | Delete a tag |

### Errors (`Schema.TaggedError`)

| Error | Meaning |
|-------|---------|
| `TagConflictError` | Tag name already exists |
| `TagNotFoundError` | Tag not found by ID |
| `InvalidTagError` | Invalid input |

---

## Google Calendar Service

### Files

| File | Purpose |
|------|---------|
| `routers/google-cal/contract.ts` | oRPC contract (calendars, events, colors) |
| `routers/google-cal/router.ts` | oRPC handler implementations |
| `routers/google-cal/cache.ts` | `GoogleCalendarCacheService` — Redis caching layer |
| `routers/google-cal/errors.ts` | `Schema.TaggedError` error types (`NonEditableGoogleEventError`) |

The actual `GoogleCalendar` Effect client lives in `packages/google-cal/src/client.ts` — the router resolves an OAuth access token per-request and builds the client with `makeGoogleCalendarService(accessToken)`.

### Router operations

**Calendars:** `list`, `get`, `create`, `update`, `delete`
**Events:** `list`, `get`, `create`, `update`, `move`, `delete`
**Colors:** `list`

### Pattern

Read handlers check the user-scoped cache first and only on a miss call `getGoogleCalendar(userId, accountId)`, which fetches the access token with `getLinkedAccessToken` (`lib/linked-account.ts`, which also checks the user owns the account) and returns the Google client. Mutating handlers invalidate relevant cache keys and publish a realtime `google-calendar` event.

```ts
list: os.calendars.list.effect(function* ({ input, context }) {
  const cache = yield* GoogleCalendarCacheService;

  // Cache-first read, scoped to the user
  const cached = yield* cache.getCachedCalendars(context.user.id, input.accountId);
  if (Option.isSome(cached)) return cached.value;

  // API fallback: ownership check + token only on a miss
  const google = yield* getGoogleCalendar(context.user.id, input.accountId);
  const data = yield* google.listCalendars();
  yield* cache.setCachedCalendars(context.user.id, input.accountId, data);
  return data;
}),
```

Cache layer details are documented in [`caching.md`](./caching.md).

### Errors

| Error | Source | Meaning |
|-------|--------|---------|
| `LinkedAccountError` | `lib/linked-account.ts` | Account not linked, or Better Auth couldn't refresh its token |
| `GoogleApiError` | `@kompose/google-cal` | Google API returned an error |
| `GoogleCalendarZodError` | `@kompose/google-cal` | Response failed Zod parse |

---

## Maps Service

**File:** `routers/maps/router.ts`

Single `search` endpoint — Google Places autocomplete. No Effect services; uses plain `fetch` against the Places API v1.

- Returns structured suggestions with `description`, `placeId`, `primary`, `secondary`
- Minimum query length: 2 characters
- Rate limited: 20 req/60s (maps-specific) on top of the 200 req/60s global limit
- Structured error logging on API failures

---

## Sync / SSE Service

### Files

| File | Purpose |
|------|---------|
| `routers/sync/contract.ts` | oRPC contract (SSE event stream) |
| `routers/sync/router.ts` | SSE endpoint handler |
| `realtime/events.ts` | Zod schemas for sync event types |
| `realtime/sync.ts` | Redis pub/sub, async event iterator |

### Sync event types

| Type | Payload | Meaning |
|------|---------|---------|
| `google-calendar` | `{ accountId, calendarId }` | Calendar data changed |
| `tasks` | `{}` | Task data changed |
| `days` | `{}` | A plugin wrote day metrics or activities, one the phone feeds was connected, or any connection was disconnected |
| `reconnect` | `{}` | Server requests client to reconnect |

### How it works

1. Client opens SSE connection via `sync.events` endpoint
2. Router fires-and-forgets each plugin's connect work (`onClientConnect` in `pluginServers`; see [`plugins.md`](./plugins.md#when-a-client-connects)): `WebhookService.renewDueWatches` to keep Google push notifications active, and `WhoopService.syncRecent`
3. `createUserSyncEventIterator` subscribes to the Redis channel `user:{userId}` and yields events as they arrive. Each stream opens its own subscriber connection (`createSubscriber()` in `@kompose/redis`), since a subscribed connection can't run other commands; if that connection drops, the stream ends so the client reconnects instead of silently missing events
4. After 11 minutes, a `reconnect` event is pushed and the iterator closes (prevents stale connections)
5. Mutations across other routers (task create/update/delete, calendar CRUD) call `publishToUser` to push events to the channel
6. When the client disconnects, the request's abort signal closes the iterator right away, which unsubscribes from Redis and ends the function. Clients close the stream 30 s after their window loses focus or is hidden (`use-realtime-sync.ts`), so a backgrounded app stops using function time.

Client note:

- The server sends an initial keepalive after Redis subscribes. Clients leave the first connection quiet and refresh task, calendar and day data queries on the first event of each replacement stream, covering changes missed during a disconnect. Browser blur/visibility loss and native backgrounding share the 30 s disconnect timer; returning reconnects. Closing a stream aborts its RPC request so a pending read cannot hold the connection open.

### Redis pub/sub functions

| Function | Purpose |
|----------|---------|
| `publishToUser` | Publish a typed `SyncEvent` to a user's Redis channel. Best effort: a failure is logged as `SYNC_PUBLISH_ERROR` and never fails the caller |
| `createUserSyncEventIterator` | Creates an `AsyncGenerator<SyncEvent>` backed by Redis subscription |

---

## Webhook Services

### Architecture

Three Effect services handle Google Calendar push notifications:

```
WebhookService (orchestrator)
├── GoogleCalendarWebhookService (provider-specific watch logic)
└── WebhookRepositoryService (database layer)
```

Dependencies are declared via `dependencies: [...]` in each service definition, so layers are wired automatically at the root.

### WebhookRepositoryService

**File:** `webhooks/webhook-repository-service.ts`

Provider-agnostic database layer. No mention of Google or any specific provider.

| Method | Purpose |
|--------|---------|
| `getAccountsByProvider` | List OAuth accounts for a user by provider |
| `listSubscriptionsForUser` | List subscriptions, optionally filtered by provider |
| `findActiveSubById` | Find an active subscription by primary key (yields error if not found) |
| `touchSubById` | Update `lastNotifiedAt` timestamp |
| `upsertSub` | Insert or update a subscription (conflict on `id`) |
| `deactivateSubById` | Mark a subscription inactive |

### GoogleCalendarWebhookService

**File:** `webhooks/google-cal/webhook-service.ts`

Google-specific watch management. Depends on `WebhookRepositoryService`.

| Method | Purpose |
|--------|---------|
| `refreshListWatch` | Create or renew a calendar-list watch subscription |
| `refreshEventsWatch` | Create or renew one calendar's event watch subscription (for IDs from `listCalendarIds`) |
| `deactivateEventsWatch` | Stop watching and deactivate a removed calendar |
| `listCalendarIds` | Fetch the user's calendar IDs from Google, minus holiday calendars, which Google can't watch |

Both refresh methods share `renewWatch`: skip a channel that is active and not near expiry, otherwise create a new channel ID, save it, then stop the old channel. A failed creation leaves the old channel running. A failed save stops the new channel. Updates match the previous row ID and active flag, so overlapping renewals keep one replacement and stop the loser without a lock. Stopping a channel is best effort.

Before Better Auth deletes a Google account, its deletion hook marks subscriptions inactive and attempts to stop their channels. This runs before the account deletion cascades away their resource IDs. Remote cleanup has a ten-second budget and does not block unlink on provider failure. In-flight renewals with an active snapshot cannot reactivate those rows. If deletion fails after a remote stop, inactive rows will be renewed on the next refresh. No cooldown state or account lock is stored; unsupported calendars retain the existing skip-and-log behavior.

Accepts a `GoogleCalendar` Effect client via `Effect.provideService` — it does not build clients internally. The caller (`WebhookService`) resolves OAuth tokens and provides the client.

### WebhookService

**File:** `webhooks/webhook-service.ts`

Top-level orchestrator. Depends on `GoogleCalendarWebhookService` and `WebhookRepositoryService`.

| Method | Purpose |
|--------|---------|
| `renewDueWatches` | On client connect. Reads the user's accounts and stored subs, and refreshes only the accounts whose stored watches show work to do |
| `refreshAccount` | After a calendar-list notification. Matches one account's watches to its calendar list on Google: watch new calendars, drop removed ones, renew what is close to expiry |
| `handleGoogleNotification` | Find the subscription for already-checked headers, clear its cache, publish realtime event |

A client connects on app start, on every return to the app, and about every 11 minutes, while a watch lasts 28 days. So `renewDueWatches` decides from the database alone, and calls Google (a token read and `calendarList.list`, then any watch calls) only for an account that:

- has no active calendar-list watch (newly linked, relinked, or a failed unlink left its rows inactive), or
- has an active watch within 12 hours of expiry (`GOOGLE_RENEWAL_BUFFER_MS`).

An inactive events watch beside a live list watch is a calendar the user removed, and is left alone.

A calendar added on Google is not visible in the stored watches. The calendar-list watch reports it, and `refreshAccount` then watches it. If that notification is lost, or the watch call it leads to fails, the calendar stays unwatched until the next list change or the account's next renewal; until then its cached events can be stale for up to the 24-hour cache TTL (see [`caching.md`](./caching.md)).

Both methods process each account independently — one revoked token does not fail the batch. Per-account errors are logged via `Effect.tapError` and caught so other accounts continue.

`handleGoogleNotification` returns business data only (`{ followUpRefresh? }`). The route has already checked the headers and replied, so its typed errors (for example, a channel with no active subscription) are only logged.

Webhook subscriptions keep both Google account identifiers:

- `accountId` is the Better Auth internal account row id and is used for DB ownership/refresh lookups.
- `providerAccountId` is Google's account id and must be used for Google Calendar cache keys and realtime payloads because clients use that id in query keys and oRPC inputs.

### Webhook route handler

**Files:** `apps/web/src/app/api/webhooks/[source]/route.ts` (the route every outside service calls), `packages/api/src/webhooks/receive.ts` (picks the source's handler), `packages/api/src/webhooks/google-cal/notification.ts` (Google Calendar's handler)

A plain Next.js handler (not an oRPC route), shared by every webhook source; see [`plugins.md`](./plugins.md#webhooks). Google calls `/api/webhooks/google-calendar`, and `handleGoogleCalendarWebhook` returns `{ response, work }`:

1. Checks the `X-Goog-Channel-Id`, `X-Goog-Resource-Id` and `X-Goog-Channel-Token` headers, answering 400 when one is missing or the token is wrong
2. Otherwise replies 200 at once. Its work runs in `after()`: `WebhookService.handleGoogleNotification`, then `WebhookService.refreshAccount` if `result.followUpRefresh` is set

`receiveWebhook` does the same two things for every source's work:

1. Logs `WEBHOOK_WORK_FAILED` if it fails (for example, a channel with no active subscription)
2. Traces it as its own root `CONSUMER` span, `Webhook.work`, because the request's spans were flushed when it replied (see `documents/otel.md`)

### Errors (`Schema.TaggedError`)

| Error | Used by | Meaning |
|-------|---------|---------|
| `WebhookRepositoryError` | Repository service | DB query failed or record not found |
| `WebhookProviderError` | Google cal service | Google API call failed |
| `WebhookAuthError` | Orchestrator | OAuth token retrieval failed |
| `WebhookValidationError` | Google cal service, orchestrator | Invalid input (bad callback URL, unexpected watch response) |

---

## Rate Limiting

**File:** `ratelimit.ts`

Redis-backed rate limiters using `@orpc/ratelimit`, with a small `RedisRateLimiter` adapter that runs its Lua script (`EVAL`) on the shared `@kompose/redis` connection.

| Limiter | Limit | Applied to |
|---------|-------|------------|
| `globalRateLimit` | 200 req / 60s per user | All authenticated endpoints |
| `mapsRateLimit` | 20 req / 60s per user | Maps search only (stacks on top of global) |

---

## Telemetry

**File:** `telemetry.ts`

Registers the OpenTelemetry provider. The `TelemetryLive` layer that sends Effect spans to it is in `@kompose/db`. Full details in [`otel.md`](./otel.md).

---

## WHOOP Service

### Files

| File | Purpose |
|------|---------|
| `routers/whoop/service.ts` | `WhoopService` (Effect.Service): grouping, sync into Postgres |

The actual WHOOP API client lives in `packages/whoop/src/client.ts` — the service resolves an OAuth access token per-request via Better Auth's generic OAuth plugin.

WHOOP has no route of its own: the apps read its data with `days.list`.

### WhoopService

Uses `Effect.Service`. Its methods need `Database`.

| Method | Purpose |
|--------|---------|
| `dataChanged` | For a WHOOP webhook: fetch and store the days the changed record can be on, for the connection of that WHOOP user, and publish a `days` sync event |
| `syncMissing` | For `days.list`: fetch and store the days of a read that the user's WHOOP connections never stored |
| `syncRecent` | When a user's client connects: fetch and store their last three days, at most once in 10 minutes, and publish a `days` sync event |

### Storage

- WHOOP days are rows in `day_metric` and `activity`, not a cache. See "Storage and sync" in [`whoop.md`](./whoop.md#storage-and-sync).
- `connection.synced_from` is the earliest day stored; `connection.synced_at` limits the fetch on connect.

### Errors (`Schema.TaggedError`)

| Error | Meaning |
|-------|---------|
| `LinkedAccountError` | Account not linked, or Better Auth couldn't refresh its token (`lib/linked-account.ts`) |
| `WhoopApiError` | WHOOP API returned an error |
| `WhoopParseError` | Response failed Zod parse |

---

## Effect Patterns

### Service definition

Services use `Effect.Service` with `accessors: true` for automatic static accessors and `dependencies: [...]` for automatic layer wiring.

```ts
export class MyService extends Effect.Service<MyService>()("MyService", {
  accessors: true,
  dependencies: [DepA.Default, DepB.Default],
  effect: Effect.gen(function* () {
    const depA = yield* DepA;
    // ...methods...
    return { method1, method2 };
  }),
}) {}
```

### Functions

Every method uses `Effect.fn("Service.method")` for automatic tracing spans.

### Error handling

- Each call to an outside API is wrapped individually in `Effect.tryPromise` with a typed `catch` that yields a `Schema.TaggedError`.
- A failed database query is a defect, not a typed error: nothing recovers from one, and the request answers with a generic 500. End every query on a path an oRPC handler runs with `.pipe(Effect.orDie)`. A transaction whose body fails with typed errors keeps them by turning only the database errors into defects, once, where it ends: `Effect.catchTags({ EffectDrizzleQueryError: Effect.die, SqlError: Effect.die })`. `SqlError` is the transaction itself failing to begin or commit. The webhook services don't follow this yet: their work logs any failure, and `Effect.catch` there doesn't see defects.
- Not-found cases yield errors (not null) so the result is always non-nullable.
- Callers handle errors with `Effect.catchTags` which is compile-time checked — the tag strings must match the error channel.

```ts
// In the service — yield error, don't return null
if (!rows[0]) {
  return yield* new WebhookRepositoryError({
    operation: "find-active-sub-by-id",
    message: "No active subscription found",
  });
}
return rows[0];

// In a webhook's work (after the reply) — log instead of failing the request
Effect.catch((error) =>
  Effect.logWarning("WEBHOOK_WORK_FAILED", { error, source })
)
```

### Layer composition

Every service layer is merged once into `AppLayer` in `runtime.ts`, and `appRuntime` (a `ManagedRuntime`) builds it once per process. Layers referenced more than once, like `DatabaseLive`, are built once, so all requests share one Postgres pool. The Better Auth hooks in `@kompose/auth` (token refresh, unlink cleanup) can't import `appRuntime` (`@kompose/api` depends on `@kompose/auth`), so they have their own, `authRuntime`; both pass `runtimeMemoMap` from `@kompose/db`, which makes them share the one `DatabaseLive` and its pool, and both include `TelemetryLive` from `@kompose/db`, so their spans are exported. Code outside oRPC handlers runs through the same runtime:

```ts
// Webhook route: reply now, do the work after the response is sent
const { response, work } = await receiveWebhook(source, request);
if (work) {
  after(() => appRuntime.runPromise(work));
}
return response;
```

Don't `Effect.provide` a service layer per request: each call builds the layer again, including a new Postgres pool.

### Postgres connections

`PgClientLive` (`@effect/sql-pg`, `packages/db/src/index.ts`) closes a pooled connection after 4 minutes unused (`idleTimeout`; the library default is 60 s) and enables TCP keepalive after 60 s idle (`keepAlive`; off by default).

- The pool checks for idle connections on a timer. Vercel suspends an instance that has no requests in flight, so the timer doesn't fire while the instance sleeps. In a local test that froze the process with `SIGSTOP`, the overdue check ran as soon as the process woke, before the waking request's query, and it closed anything idle for longer than `idleTimeout`. With 60 s, any request after a gap of more than a minute opened a new connection (TCP, TLS, startup and SCRAM).
- Supabase doesn't document an idle timeout for client connections to its pooler. Supavisor's own `client_idle_timeout` defaults to 0 (off). In transaction mode an idle client holds no Postgres connection, so keeping it open only uses a pooler client slot.
- If the pooler closes the connection while the instance sleeps, the pool replaces it on the next checkout and the request still succeeds. A connection dropped without a close (for example by a NAT) is what keepalive is for. Vercel doesn't document an idle timeout for its egress. 4 minutes stays under the 350 s that AWS NAT gateways use, which matters if a sleeping instance can't send keepalive probes.
- Vercel's own guide suggests a short idle timeout (about 5 s) with `attachDatabasePool`. That guidance is about connections leaking from suspended instances when the database has few connection slots. `@effect/sql-pg`'s pool isn't one of the pool types `attachDatabasePool` lists, and here the transaction pooler sits between the instances and Postgres.

The Better Auth client (`packages/db/src/legacy.ts`, postgres.js) uses its defaults: no idle timeout, 60 s keepalive, and a lifetime of 30–60 minutes per connection. It already keeps idle connections across suspensions, so it's left as is.

Better Auth reads through the Drizzle relations-v2 adapter with `advanced.database.joins` on. Where it needs a row together with its user (an OAuth sign-in looking up the account's owner, or a user by email with their accounts), it uses one joined query instead of two. The joins go through the auth relations in `packages/db/src/schema/relations.ts`, which follow Better Auth's naming (`account.user`, `session.user`, `user.accounts`, `user.sessions`). Sessions are read from Redis, so `session.user` is only used when a session isn't cached.

### Effect ↔ oRPC bridge

- `createContext` adds `effect/context` (from `appRuntime.context()`) to the oRPC context. `@orpc/effect` runs every `.effect(...)` handler with that context and the request's abort signal, so a cancelled request interrupts its fiber.
- A handler's effect can only fail with errors its contract declares; anything else is a compile error. `@orpc/effect` throws the failure, or a defect, as-is, so middleware sees Effect failures and thrown errors alike.
- `packages/api/src/index.ts` implements the whole contract once, with the request context, so the Effect services in it are typed. Every router starts from its part of `authed` (`authed.tags`), which adds `requireAuth` and the global rate limit; a router can't leave them out. A router is a plain object of procedures; `appRouter` hangs each one on `app`, the same contract without the middleware, which checks it against the contract. Wrapping a router in `os.router(...)` would add the middleware a second time.

### Client errors

A client only gets the errors a procedure's contract declares with `.errors`: one of oRPC's standard codes (which sets the HTTP status) and a message written for users. oRPC marks an error `defined` when its code is one the contract declares. That includes its own `BAD_REQUEST` for input that fails validation, on a procedure that declares `BAD_REQUEST`.

```ts
// contract.ts
const tagNotFound = { NOT_FOUND: { message: "Tag not found." } };
export const updateTag = oc
  .errors({ BAD_REQUEST: {}, CONFLICT: {}, ...tagNotFound })
  .input(...)

// router.ts
update: os.update.effect(function* ({ context, errors, input }) {
  return yield* TagService.use((service) => service.updateTag(...)).pipe(
    Effect.catchTags({
      InvalidTagError: sendMessageAs(errors.BAD_REQUEST),
      TagConflictError: sendMessageAs(errors.CONFLICT),
      TagNotFoundError: sendAs(errors.NOT_FOUND),
    })
  );
}),
```

- The handler's effect may only fail with those errors, so a service error nobody mapped is a compile error. Map each one with `Effect.catchTags` and the helpers in `errors.ts`:
  - `sendAs(errors.X)` sends the contract's message. Use it when the error's own `message` is for logs, as with `LinkParseError` and `GoogleApiError`.
  - `sendMessageAs(errors.X)` sends the error's own `message`. Only for a class whose `message` is written for the user; its doc comment says so. A class with fixed copy overrides `get message()` (`TagConflictError`, `LinkedAccountError`, `CronometerSignInError`).
- The caught error is kept as the `cause`, so it is in traces and never sent.
- A failure the handler raises itself is the declared error directly: `Effect.fail(errors.NOT_FOUND({ message }))`.
- Anything that should be a generic 500 is a defect: `Effect.orDie` on a database query, `Effect.die` for a response from a provider that doesn't parse. oRPC sends a defect as `INTERNAL_SERVER_ERROR` and keeps the details on the server and in traces.
- An `ORPCError` thrown by middleware (such as `UNAUTHORIZED` from `requireAuth`) is sent unchanged.
- The Google Calendar procedures share their errors: the contract builds them from one `oc.errors(...)` base, and the router maps them with `sendGoogleErrors`.
- Clients show `errorMessage(error)` from `@kompose/state/errors`: the API's message, a generic one for 500s, or a connection message when the request never reached the API. Shared mutation hooks report failures through the host app's `notifyError` (a toast on web, an alert on native) and roll back optimistic updates.

| Failure | Code |
|-------|------|
| `InvalidTagError`, `InvalidTaskError`, `NonEditableGoogleEventError`, `CronometerSignInError`, Better Auth refusing to unlink an account | `BAD_REQUEST` |
| `TagNotFoundError`, `TaskNotFoundError`, data for a plugin that isn't connected | `NOT_FOUND` |
| `TagConflictError` | `CONFLICT` |
| `LinkedAccountError` | `PRECONDITION_FAILED` |
| `LinkParseError` | `UNPROCESSABLE_CONTENT` |
| `GoogleApiError`, `CronometerApiError`, `GoogleMapsError` | `BAD_GATEWAY` |

---

## Runtime Entry Points

| Entry point | File | Behavior |
|-------------|------|----------|
| oRPC handler | `apps/web/src/app/api/rpc/[[...rest]]/route.ts` | All oRPC routes — tasks, tags, google-cal, maps, sync |
| SSE connect | `routers/sync/router.ts` | Fire-and-forget each plugin's connect work (`renewDueWatches`, `syncRecent`), then return Redis iterator |
| Webhooks | `apps/web/src/app/api/webhooks/[source]/route.ts` | The source's handler checks the call and replies; its work (for Google Calendar: `handleGoogleNotification`, then `refreshAccount` if the calendar list changed) runs in `after()` through `appRuntime` |
