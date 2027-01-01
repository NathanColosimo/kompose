# Services

The backend is `packages/api/src/`: oRPC routers (`routers/`, aggregated in
`routers/index.ts`), Effect services, the webhook handlers (`webhooks/`) and
the realtime stream (`realtime/`). This note holds the patterns every
service follows and the rules that aren't visible in one file. Per-feature
notes: [caching.md](./caching.md), [plugins.md](./plugins.md),
[whoop.md](./whoop.md), [link-parsing.md](./link-parsing.md),
[otel.md](./otel.md).

## Effect patterns

### Service definition

A service is a `Context.Service` class with a `make` effect and a static
`layer` that provides what it depends on:

```ts
export class TagService extends Context.Service<TagService>()("TagService", {
  make: Effect.gen(function* () {
    const listTags = Effect.fn("TagService.listTags")(function* (userId: string) {
      // ...
    });
    return { listTags };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
```

- Every method is `Effect.fn("Service.method")`, which is its tracing span.
- A caller reads a service with `Service.use((service) => service.method(...))`
  or `yield* Service`.

### Error handling

- Each call to an outside API is wrapped on its own in `Effect.tryPromise`
  with a typed `catch` that yields a `Schema.TaggedError`.
- **A failed database query is a defect, not a typed error:** nothing
  recovers from one, and the request answers with a generic 500. End every
  query on a path an oRPC handler runs with `.pipe(Effect.orDie)`.
- A transaction whose body fails with typed errors keeps them by turning
  only the database errors into defects, once, where it ends:
  `Effect.catchTags({ EffectDrizzleQueryError: Effect.die, SqlError: Effect.die })`.
  `SqlError` is the transaction itself failing to begin or commit.
- The Google webhook service doesn't follow this yet: the `Effect.catch` that
  keeps one account's failure from stopping the others doesn't see defects.
- Not-found cases yield errors, not null, so a result is never nullable.
- Callers handle errors with `Effect.catchTags`, which is checked at compile
  time.

### Layer composition

Every service layer is merged once into `AppLayer` in `runtime.ts`, and
`appRuntime` (a `ManagedRuntime`) builds it once per process. A layer
referenced more than once, like `DatabaseLive`, is built once, so all
requests share one Postgres pool.

- **Don't `Effect.provide` a service layer per request:** each call builds
  the layer again, including a new Postgres pool.
- The Better Auth hooks in `@kompose/auth` (token refresh, unlink cleanup)
  can't import `appRuntime`, because `@kompose/api` depends on
  `@kompose/auth`. They have their own, `authRuntime`. Both pass
  `runtimeMemoMap` from `@kompose/db`, which makes them share the one
  `DatabaseLive` and its pool, and both include `TelemetryLive`, so their
  spans are exported.
- Code outside oRPC handlers runs through the same runtime:

  ```ts
  // Webhook route: reply now, and keep the function alive for the work
  const { response, work } = await receiveWebhook(source, request);
  if (work) {
    waitUntil(appRuntime.runPromise(work));
  }
  return response;
  ```

### Effect ↔ oRPC bridge

- `createContext` adds `effect/context` (from `appRuntime.context()`) to the
  oRPC context. `@orpc/effect` runs every `.effect(...)` handler with that
  context and the request's abort signal, so a cancelled request interrupts
  its fiber. Handlers never provide layers.
- `packages/api/src/index.ts` implements the whole contract once, with the
  request context, so the Effect services in it are typed. Every router
  starts from its part of `authed` (`authed.tags`), which adds `requireAuth`
  and the global rate limit; a router can't leave them out.
- A router is a plain object of procedures; `appRouter` hangs each one on
  `app`, the same contract without the middleware, which checks it against
  the contract. Wrapping a router in `os.router(...)` would add the
  middleware a second time.
- Mutating handlers publish a realtime event (`publishToUser`).

### Client errors

A client only gets the errors a procedure's contract declares with
`.errors`: one of oRPC's standard codes (which sets the HTTP status) and a
message written for users.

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

- The handler's effect may only fail with those errors, so a service error
  nobody mapped is a compile error. Map each one with `Effect.catchTags` and
  the helpers in `errors.ts`:
  - `sendAs(errors.X)` sends the contract's message. Use it when the error's
    own `message` is for logs, as with `LinkParseError` and `GoogleApiError`.
  - `sendMessageAs(errors.X)` sends the error's own `message`. Only for a
    class whose `message` is written for the user; its doc comment says so.
    A class with fixed copy overrides `get message()` (`TagConflictError`,
    `LinkedAccountError`, `CronometerSignInError`).
- The caught error is kept as the `cause`, so it is in traces and never
  sent.
- A failure the handler raises itself is the declared error directly:
  `Effect.fail(errors.NOT_FOUND({ message }))`.
- Anything that should be a generic 500 is a defect: `Effect.orDie` on a
  database query, `Effect.die` for a provider response that doesn't parse.
  oRPC sends a defect as `INTERNAL_SERVER_ERROR` and keeps the details on
  the server and in traces.
- An `ORPCError` thrown by middleware (such as `UNAUTHORIZED` from
  `requireAuth`) is sent unchanged. oRPC's own `BAD_REQUEST` for input that
  fails validation counts as declared on a procedure that declares
  `BAD_REQUEST`.
- The Google Calendar procedures share their errors: the contract builds
  them from one `oc.errors(...)` base, and the router maps them with
  `sendGoogleErrors`.
- Clients show `errorMessage(error)` from `@kompose/state/errors`: the API's
  message, a generic one for 500s, or a connection message when the request
  never reached the API. Shared mutation hooks report failures through the
  host app's `notifyError` (a toast on web, an alert on native) and roll
  back optimistic updates.

| Failure | Code |
|-------|------|
| `InvalidTagError`, `InvalidTaskError`, `NonEditableGoogleEventError`, `CronometerSignInError`, Better Auth refusing to unlink an account | `BAD_REQUEST` |
| `TagNotFoundError`, `TaskNotFoundError`, data for a plugin that isn't connected | `NOT_FOUND` |
| `TagConflictError` | `CONFLICT` |
| `LinkedAccountError` | `PRECONDITION_FAILED` |
| `LinkParseError` | `UNPROCESSABLE_CONTENT` |
| `GoogleApiError`, `CronometerApiError`, `GoogleMapsError` | `BAD_GATEWAY` |

## Postgres connections

`PgClientLive` (`@effect/sql-pg`, `packages/db/src/index.ts`) closes a
pooled connection after 4 minutes unused (`idleTimeout`; the library default
is 60 s) and enables TCP keepalive after 60 s idle (`keepAlive`; off by
default).

- **Why 4 minutes.** The pool checks for idle connections on a timer.
  Vercel suspends an instance with no requests in flight, so the timer
  doesn't fire while it sleeps; the overdue check runs as the process wakes,
  before the waking request's query, and closes anything idle for longer
  than `idleTimeout`. With 60 s, any request after a gap of more than a
  minute opened a new connection (TCP, TLS, startup and SCRAM). 4 minutes
  stays under the 350 s that AWS NAT gateways use, which matters if a
  sleeping instance can't send keepalive probes.
- If the pooler closes the connection while the instance sleeps, the pool
  replaces it on the next checkout and the request still succeeds.
  Supavisor's `client_idle_timeout` defaults to 0 (off), and in transaction
  mode an idle client holds no Postgres connection, only a pooler client
  slot.
- Vercel's guide suggests a short idle timeout (about 5 s) with
  `attachDatabasePool`. That is about connections leaking from suspended
  instances when the database has few slots. `@effect/sql-pg`'s pool isn't
  one `attachDatabasePool` supports, and here the transaction pooler sits
  between the instances and Postgres.
- The Better Auth client (`packages/db/src/legacy.ts`, postgres.js) uses its
  defaults: no idle timeout, 60 s keepalive, a lifetime of 30 to 60 minutes
  per connection. It already keeps idle connections across suspensions.
- Better Auth reads through the Drizzle relations-v2 adapter with
  `advanced.database.joins` on: a row together with its user is one joined
  query. The joins go through the auth relations in
  `packages/db/src/schema/relations.ts`, which follow Better Auth's naming
  (`account.user`, `session.user`, `user.accounts`, `user.sessions`).
  Sessions are read from Redis, so `session.user` is only used when a
  session isn't cached.

## Tasks

Task completion is per occurrence: a `following` update applies other edits
to the series but applies `status` only to the selected occurrence. New later
occurrences start as `todo`.

## Google Calendar

The handlers' logic is `routers/google-cal/service.ts`.

- Every request first resolves the account to the user's own linked row
  (`getLinkedAccount` in `lib/linked-account.ts`), then reads the cache, and
  only on a miss fetches an access token (`getLinkedAccessToken`) and calls
  Google. See [caching.md](./caching.md).
- Mutating handlers invalidate the cache keys they touch and publish a
  `google-calendar` event.

## SSE realtime sync

`sync.events` is a Server-Sent Events stream of `SyncEvent`s
(`realtime/events.ts`): `google-calendar`, `tasks`, `days`, `reconnect`,
`keepalive`.

1. On connect, the router fires and forgets each plugin's connect work
   (`onClientConnect` in `pluginServers`; see
   [plugins.md](./plugins.md#when-a-client-connects)).
2. `createUserSyncEventIterator` subscribes to the Redis channel
   `user:{userId}`. Each stream opens its own subscriber connection, since a
   subscribed connection can't run other commands. If that connection
   drops, the stream ends so the client reconnects instead of silently
   missing events.
3. The server sends a keepalive once Redis has subscribed and every 10
   seconds after. A client that hears nothing for 30 seconds takes the
   connection for dead, closes it and reconnects, for as long as it takes.
4. After 11 minutes the server sends `reconnect` and closes the stream, so
   no connection goes stale.
5. A client that leaves calls `sync.close` with the ID it opened the stream
   with. That goes out on the user's Redis channel, and the stream with that ID
   ends. Vercel doesn't tell a function that its client left, so without the
   call a stream stays open until step 4. That still happens when the call
   can't be sent (iOS suspended the app, the browser or desktop app quit, or
   the network is gone), or gets there before the stream has subscribed.

- **Clients close the stream 30 s after their window loses focus or is
  hidden**, or the phone app goes to the background
  (`use-realtime-sync.ts`), so a backgrounded app stops using function
  time. Returning reconnects. Closing a stream aborts its RPC request, so a
  pending read can't hold the connection open.
- **Don't use Vercel's `supportsCancellation` for this.** It aborts the
  request's signal when a client leaves, but then retires the function
  instance if nothing else is running on it, so the next request starts cold.
  In a test that was 8 of 8 streams. After 4 of 4 that ended by themselves, the
  instance answered the next request.
- **The first connection invalidates nothing.** It only tries again what
  failed to load. On the first event of each replacement stream the client
  refreshes task, tag, calendar and day data queries, which covers changes
  missed while disconnected.
- **`publishToUser` is best effort:** a failure is logged as
  `SYNC_PUBLISH_ERROR` and never fails the caller.

## Google Calendar webhooks

Google's push notifications arrive at the route every outside service calls
(`/api/webhooks/[source]`; [plugins.md](./plugins.md#webhooks)).
`handleGoogleCalendarWebhook` checks the `X-Goog-Channel-Id`,
`X-Goog-Resource-Id` and `X-Goog-Channel-Token` headers (400 when one is
missing or the token is wrong), replies 200 at once, and then does its work
(`waitUntil`). `handleGoogleNotification` clears the subscription's cache and
publishes the realtime event, then syncs the stored copy
([plugins.md](./plugins.md#calendar-tables)). Only a calendar-list change calls
`refreshAccount` to pick up new calendars. Failed work is only logged
(`WEBHOOK_WORK_FAILED`), and it is traced as its own root span
([otel.md](./otel.md)).

### Renewing watches

A client connects on app start, on every return to the app, and about every
11 minutes, while a watch lasts 28 days. So `renewDueWatches` decides from
the database alone, and calls Google only for an account that:

- has no active calendar-list watch (newly linked, relinked, or a failed
  unlink left its rows inactive), or
- has an active watch within 12 hours of expiry
  (`GOOGLE_RENEWAL_BUFFER_MS`).

Rules:

- An inactive events watch beside a live list watch is a calendar the user
  removed, and is left alone.
- A calendar added on Google isn't in the stored watches. The calendar-list
  watch reports it, and `refreshAccount` then watches it. If that
  notification is lost, or the watch call fails, the calendar stays
  unwatched until the next list change or the account's next renewal; until
  then its cached events can be stale for up to the 24-hour cache TTL.
- Holiday calendars are left out: Google can't watch them.
- Each account is processed on its own: one revoked token doesn't fail the
  batch.
- **Renewing a channel** (`renewWatch`): skip one that is active and not
  near expiry; otherwise create a new channel ID, save it, then stop the
  old channel. A failed creation leaves the old channel running. A failed
  save stops the new channel. Updates match the previous row ID and active
  flag, so overlapping renewals keep one replacement and stop the loser
  without a lock. Stopping a channel is best effort.
- **Unlinking.** Before Better Auth deletes a Google account, its deletion
  hook marks the subscriptions inactive and tries to stop their channels,
  before the delete cascades away their resource IDs. Remote cleanup has a
  ten-second budget and doesn't block the unlink. In-flight renewals with
  an active snapshot can't reactivate those rows. If deletion fails after a
  remote stop, the inactive rows are renewed on the next refresh.

### The two account IDs

A webhook subscription keeps both, and they are not interchangeable
([caching.md](./caching.md#account-id-invariant)):

- `accountId` is the Better Auth account row's ID. Ownership checks, token
  lookups and cache keys use it.
- `providerAccountId` is Google's ID for the account. Realtime payloads use
  it, because clients use that ID in query keys and oRPC inputs.

## Rate limits

`ratelimit.ts`, Redis-backed through `@orpc/ratelimit`, per user:

- `globalRateLimit`: 600 requests a minute, on every authenticated
  procedure, MCP's tools included. All of a person's devices and agents share
  it. The calendar asks once per calendar and month, so with 10 calendars
  200 ran out after about 18 new months, and saves were then refused too. It
  isn't higher because Google's Calendar API refuses an account after 600 a
  minute, and the apps don't wait that refusal out.
- `mapsRateLimit`: 20 a minute, on Maps search, on top of the global one.
- `signInRateLimit`: 5 a minute, on connecting a plugin with a typed
  password, on top of the global one.

The apps wait as long as `Retry-After` says, up to the full minute, before
they ask again. A refused save looks saved until then.
