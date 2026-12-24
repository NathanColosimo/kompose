# Caching

Google Calendar data is cached in Redis so a read doesn't wait on Google.
Webhooks invalidate it as things change; the TTLs (24 hours for everything)
are only a backstop for a notification that never came.

```
Client request
  ▼
getLinkedAccount (the user owns this account, and it is still linked)
  ▼
Cache lookup (key scoped to the user and the local account row)
  ├── HIT  → return cached data
  └── MISS → access token → Google API → fill the cache → return
```

The service is `GoogleCalendarCacheService`
(`packages/api/src/routers/google-cal/cache.ts`), over the shared
best-effort JSON cache `makeRedisJsonCache`
(`packages/api/src/lib/redis-cache.ts`). It uses the one `redis` connection
from `@kompose/redis`, which Better Auth, the rate limiters and sync
publishes use too.

## Keys

| Resource | Key |
|----------|-----|
| Calendar list | `gcal:cals:{userId}:{accountId}` |
| Single calendar | `gcal:cal:{userId}:{accountId}:{calendarId}` |
| Colors | `gcal:colors:{userId}:{accountId}` |
| Event list | `gcal:events:{userId}:{accountId}:{calendarId}:{timeMin}:{timeMax}` |
| Single event | `gcal:event:{userId}:{accountId}:{calendarId}:{eventId}` |

`{accountId}` here is the local account row's ID; see
[Account ID invariant](#account-id-invariant).

- Every request resolves that row with `getLinkedAccount` before it touches
  Redis. A missing or ambiguous row fails with `LinkedAccountError`, on a
  cache hit too. A cache hit doesn't fetch or refresh an OAuth token.
- Unlinking deletes the row, so later requests can't read what was cached.
  Relinking creates a new row ID and so new keys. An in-flight read keeps
  the row ID it started with when it writes, so it can't fill the new
  account's cache. Old entries expire by TTL.
- The apps ask for events by whole months, so the event-list keys repeat
  and hit.

## Invalidation

- **A Google webhook invalidates broadly,** because it doesn't say what
  changed: a calendar-list notification clears the account's calendars
  (`invalidateCalendars`), and an events notification clears every event
  list and single event of that calendar (`invalidateAllEvents`). Both are
  in `handleGoogleNotification`.
- **A write through Kompose invalidates what it touched:** the calendar's
  event lists (`invalidateEventLists`) and the event's own key
  (`invalidateEvent`). A move clears the lists of both calendars. A new
  event has no key of its own to clear. A calendar write clears the
  calendars; deleting a calendar clears its events too.
- **A write to an occurrence also clears its series**
  (`recurringEventId`), for `events.update`, `events.move`,
  `events.respond` and `events.delete`: a series write ("Entire series",
  "This and following") rewrites or ends the master.
- **These invalidations and the realtime publish run whether the write
  succeeded or not** (`invalidateGoogleCalendarEvents` in `refresh.ts`, via
  `Effect.ensuring`), since a series write can change Google and still fail
  part way.
- Prefix deletes use Redis `SCAN`, not `KEYS`, which would block Redis
  (`remove` in `lib/redis-cache.ts`).

## Cache failures never fail a request

`makeRedisJsonCache` handles them in one place, so handlers call cache
methods with nothing to catch:

- A read that fails (a Redis error, invalid JSON, or a payload the Zod
  schema rejects) is a miss, `Option.none()`.
- A write or delete that fails does nothing.
- Each failure is logged as `CACHE_ERROR` with `{ message, operation }`, so
  it is on the request's trace.

## Account ID invariant

An account has two IDs, and each has its place:

- **The provider's ID** (`account.account_id`, Google's ID for the
  account): Google Calendar inputs, saved preferences, client query keys
  and realtime events. The apps learn it from `plugins.connections`, as each
  connection's `providerAccountId`. They never see the local row ID.
- **The local row's ID** (`account.id`): cache keys and methods, and Better
  Auth's token, profile and unlink selectors.

`getLinkedAccount` resolves the provider ID to the user's local row, and
`getLinkedAccessToken` fetches a token for that exact linkage on a cache
miss.

A webhook subscription stores both. Its cache invalidation uses
`webhook_subscription.account_id`, matching cache reads; its realtime
payloads use `webhook_subscription.provider_account_id`, matching client
query keys.
