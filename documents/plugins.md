# Plugins

A **plugin** is an outside service a user connects. Today that is Google Calendar, WHOOP, Cronometer and Apple Health; later Outlook, Linear, Notion, Zoom.

Every plugin is built into the app. Nothing is loaded at runtime.

The plugin system is only the part every such service needs:

| Shared part | What it does |
| --- | --- |
| The list | Names each plugin and how it connects |
| Connections | One row per linked account, with its status, or one per user for a plugin the phone feeds or one that signs in with a password |
| Tokens | Encrypts each account's tokens and refreshes them safely |
| Webhooks | One route that receives calls from outside services |
| Disconnecting | One procedure for every connection, and one hook that runs a plugin's cleanup at its provider |
| Data tables | One table per kind of data, which every plugin of that kind writes and screens read |
| Client connects | One list of what each plugin does when a user's client connects |

Everything else about a service is ordinary code that belongs to it: the router that fetches its data, its state, and the components that draw it.

## The rule for shared code

Shared code needs two users. A feature with one implementation stays plain code, and the shared shape is designed from the two real cases when the second one arrives.

So these are not plugins, and have no plugin interface:

| Feature | Why | Where it lives |
| --- | --- | --- |
| Link previews (Spotify, YouTube, Substack) | Nothing to link: they use Kompose's own keys, and a user never sees them as a choice | The link parser's own list of providers. See [`link-parsing.md`](./link-parsing.md) |
| Place search | One provider, with Kompose's key | The `maps` router. See [`maps.md`](./maps.md) |
| Meeting links | One table of hosts | `packages/google-cal/src/meeting.ts`. See [`meeting-links.md`](./meeting-links.md) |
| Creating a Meet link | Part of writing a Google Calendar event | `buildGoogleMeetConferenceData` in `packages/state/src/meeting.ts` |

A service can be a plugin and also be in one of these lists. When a preview needs the user's own account, such as a private GitHub pull request or a private Notion page, that service is a plugin for the linked account, and its entry in the link parser's list fetches with that account's token. Spotify, YouTube, and Substack stay in the list only. No preview needs an account yet, so the link parser takes only the URL today.

## The list

`packages/plugins/src/index.ts` (`@kompose/plugins`) holds one object per plugin: `id`, `name`, `description`, `dayData` (it writes [day metrics and activities](#day-metrics-and-activities)), and `link`, which says how it connects. It depends only on zod, so web, native, and the server all import it.

The `id` is stored in `connection.plugin_id` and is the last part of the plugin's webhook URL. Every ID is declared once, in `pluginIds` at the top of that file, and every provider once, in `pluginProviders`. Nothing else spells them out as plain strings:

| Where | How it is held to the lists |
| --- | --- |
| TypeScript, on the server and in both apps | The `PluginId` and `PluginProvider` types. A misspelt ID does not compile |
| Writes to the database | `connection.plugin_id` and `webhook_subscription.provider` are text columns that Drizzle types from the lists (`text("plugin_id", { enum: pluginIds })`), so a query that writes or filters on any other value does not compile |
| Strings from outside, such as the webhook URL | `pluginIdSchema` and `pluginProviderSchema` |
| The API | The connection contract is derived from the table, so `pluginId` is a `PluginId` in the apps too |

The columns stay text on purpose: a new plugin needs no migration. Postgres itself accepts any string, so SQL written by hand is not checked.

Better Auth types an account's `providerId` as a plain string. To ask whether an account belongs to a plugin, use `getPluginForProvider(account.providerId)?.id === "google-calendar"`, which the compiler checks.

`link` is one of three, and the rest of an entry depends on it:

| `link` | Plugins | The entry also has |
| --- | --- | --- |
| `oauth` | Google Calendar, WHOOP | `provider` (the Better Auth provider whose accounts link it), `multipleAccounts`, `canSignIn` |
| `device` | Apple Health | Nothing. See [Plugins the phone feeds](#plugins-the-phone-feeds) |
| `password` | Cronometer | Nothing. See [Plugins that sign in with a password](#plugins-that-sign-in-with-a-password) |

The IDs of `device` plugins are also listed in `devicePluginIds`, which types the routes only they may call. An entry whose `id` and `link` disagree does not compile.

## Connections

One `connection` table for every plugin: `id`, `userId`, `pluginId`, `accountId` (the Better Auth `account` row; unique, cascades on unlink; null for a [plugin the phone feeds](#plugins-the-phone-feeds) or [one that signs in with a password](#plugins-that-sign-in-with-a-password)), `credential` (what a password plugin signs in with, encrypted; null for every other plugin), `status` (`active` or `needs-reauth`), the account's profile (`email`, `name`, `image`, `profile_updated_at`), and how far its stored data goes (`synced_from`, `synced_at`; see [Keeping the rows current](#keeping-the-rows-current)).

- **Linking:** `connectLinkedAccount` in `packages/auth/src/connections.ts` is a Better Auth `account.create.after` hook. It adds a row whenever an account from a plugin's provider is linked.
- **Disconnecting:** the apps call `plugins.disconnect` with the connection's ID, whatever the plugin. For a connection with an account, the server unlinks the account through Better Auth (`auth.api.unlinkAccount`, as the request's session), which deletes the account row, and the connection with it; the plugin's [unlink cleanup](#unlinking) runs first. For a [plugin the phone feeds](#plugins-the-phone-feeds) it deletes the connection row. Either way the rows the plugin stored go with the connection, and the `days` realtime event tells the user's other clients. A connection that isn't the user's, or is already gone, changes nothing.
- **No app unlinks over HTTP.** Better Auth's `/unlink-account` is in `disabledPaths`, which turns the route off over HTTP only; `auth.api.unlinkAccount` still runs its checks and hooks. The call passes `disableRefresh`, for the reason `createContext` does: the mobile app saves a refreshed session cookie only from `/get-session`.

Columns are added by the first plugin that needs them.

### Unlinking

Some services should be told when a user unlinks: to stop sending webhooks, or to end the access the user granted. A plugin does that in an **unlink cleanup**, one function listed in `unlinkCleanups` in `packages/auth/src/unlink-cleanup.ts`, keyed by `PluginId`:

```ts
type UnlinkCleanup = (
  account: Account,
  accessToken: Effect.Effect<string, unknown>
) => Effect.Effect<void, unknown, Database>;
```

- **It runs before the account row is deleted,** from Better Auth's `account.delete.before` hook, so the account's token still exists. `accessToken` fetches it only when the cleanup uses it.
- **A cleanup that fails, or takes over 10 seconds, doesn't stop the unlink.** It is logged as `PLUGIN_UNLINK_CLEANUP_FAILED` with the plugin's ID.
- **It runs on `authRuntime`** (`packages/auth/src/runtime.ts`), which has the `Database` service and shares the API's Postgres pool. The hook belongs to Better Auth, and `@kompose/api` imports `@kompose/auth`, not the other way round, so the API's `appRuntime` and its services aren't there.
- **A plugin with nothing to tell its provider has no entry.**

Cleanups today:

| Plugin | What it does |
| --- | --- |
| `google-calendar` | Stops the account's watch channels, so Google stops calling for its calendars |
| `whoop` | Revokes the user's access at WHOOP, which also stops WHOOP's calls for that user |

## Sign-in providers

A user signs in to Kompose with Google or Apple. Each plugin says whether its provider's accounts can also sign in (`canSignIn`): Google's can, WHOOP's only connect the plugin. The field is required, so a new plugin has to choose.

Better Auth asks `validateSignInProvider` (`packages/auth/src/sign-in-providers.ts`, its `user.validateUserInfo` option) on the OAuth callback, before an account signs in, signs up, or is linked. An account that can't sign in passes only when a signed-in user started the link. So a WHOOP account never opens a session, and one with a Kompose user's email isn't linked to that user.

Such an account doesn't count as a way back in. Better Auth refuses to unlink a user's last account; `keepSignInAccount` also refuses to unlink the last account they can sign in with (`FAILED_TO_UNLINK_LAST_SIGN_IN_ACCOUNT`). `plugins.disconnect` answers either refusal with `BAD_REQUEST` and Better Auth's message, which Settings shows.

## Profiles

Better Auth doesn't store a linked account's name, email, or picture. `accountInfo` works them out on every call: for Google from the ID token the last token refresh returned, and for WHOOP with a request to WHOOP. So the profile is copied onto the connection, and `plugins.connections` (`packages/api/src/routers/plugins/router.ts`) keeps it fresh:

- **First read:** a connection with no `profile_updated_at` has never been fetched. The request asks the provider once, through `accountInfo`, and stores the answer.
- **Every later read** answers from the row and asks no provider.
- **After a day:** the request still answers from the row. It then fetches the profile again after the reply is sent (`waitUntil`), in its own `Plugins.refreshProfiles` trace, so the next read has it.
- **`profile_updated_at` is when the profile was last written.** A failed lookup keeps what is stored and leaves the time alone, so the next read tries again.
- **A `needs-reauth` connection isn't asked,** because its token no longer works. It is fetched again once the user reconnects it.
- **The calendar reads the same request** (`pluginConnectionsQueryAtom` in `@kompose/state`) for the user's Google accounts and their names, so they cost one request shared with Settings. Each connection carries `providerAccountId`, the provider's own ID for the account, which calendar requests name (the account ID invariant in [`caching.md`](./caching.md#account-id-invariant)). A `needs-reauth` account stays in the calendar: its requests answer from cache while they can, then fail with "reconnect it in Settings". Clients keep the answer for five minutes, and refetch at once after linking or unlinking.

## Settings

Web (`plugin-connections-settings.tsx`) draws one section per plugin from the list, with the accounts linked to it. Native lists the plugins under Connections and gives each its own page (`connections/[plugin].tsx`; see [mobile.md](./mobile.md#settings)). Both use `usePluginConnections` in `@kompose/state`.

- **Link account** calls `linkSocial` with the plugin's provider. A plugin that allows one account hides it once it has one.
- **A plugin the phone feeds** has no Link account button: its section says to connect it on the iPhone. Its connection shows as "Your iPhone" with when data last arrived.
- **Reconnect** shows on a connection that is `needs-reauth`, and links the same account again.

### What Google asks the user

Google sends a refresh token only with its consent screen, and shows that screen by itself only the first time a user grants access.

| Flow | `prompt` sent to Google | What the user sees |
| --- | --- | --- |
| Sign-in (`/sign-in/social`) | None | Consent the first time. After that nothing, or Google's account chooser when several accounts are signed in |
| Link account and Reconnect (`/link-social`) | `select_account consent` | The account chooser, then consent, every time |

- **Linking always asks.** The chooser is how a user links a second Google account, and consent is how Reconnect gets a new refresh token. `googleLinkConsent` (`packages/auth/src/google-oauth.ts`) is a Better Auth hook on the server, so app versions that are already installed link this way too.
- **A sign-in that returns no refresh token keeps the stored one.** Better Auth writes only the tokens Google returns.
- **A new account with no refresh token starts as `needs-reauth`** (`connectLinkedAccount`). This happens when Google already has the user's consent but Kompose no longer has the account, for example after an unlink.
- **Only linking clears `needs-reauth`** (`reactivateConnection`). A sign-in also updates the account, but it can leave the refresh token that stopped working.

## Tokens

Better Auth stores each account's tokens and refreshes them when a caller asks for one with `auth.api.getAccessToken`. Kompose adds three things:

- **Encryption:** `account.encryptOAuthTokens` is on. Tokens are encrypted with `BETTER_AUTH_SECRET_V2`, version 2 in Better Auth's `secrets` list, so their ciphertext starts with `$ba$2$`. There is no older key. Don't set a `BETTER_AUTH_SECRET` or `AUTH_SECRET` environment variable: Better Auth reads those names by itself and decrypts untagged ciphertext with them. Better Auth still reads a plaintext token and encrypts it at the account's next refresh, and it treats any even-length hex string as encrypted.
- **A lock on refresh:** Better Auth's refresh takes no lock ([better-auth#11561](https://github.com/better-auth/better-auth/issues/11561)). Two requests that find an expired token both refresh with the same refresh token. WHOOP's refresh tokens work once, so it refuses the second request.
- **`needs-reauth`:** Better Auth's refresh drops the provider's error ([better-auth#12453](https://github.com/better-auth/better-auth/issues/12453)), so a revoked grant looks like any other failure.

`pluginOAuthTokens` (`packages/auth/src/oauth-tokens.ts`) is a Better Auth plugin that adds the last two for every plugin provider. It runs before Better Auth's `/get-access-token` and `/account-info`:

1. An access token more than 30 seconds from expiry is left alone, without a lock.
2. Otherwise it locks the account row, checks again, and refreshes with the provider's own `refreshAccessToken` from Better Auth. The token URL, client credentials, and extra parameters all come from the provider's Better Auth config, so a new plugin adds nothing here.
3. When the provider answers `invalid_grant`, the connection becomes `needs-reauth` and Settings shows Reconnect.

Better Auth then answers the request. It refreshes only within 5 seconds of expiry, so it finds a valid token and returns it.

- **`/refresh-token` is in `disabledPaths`.** It always refreshes, without the lock. Don't call `auth.api.refreshToken` on the server either.
- **`/get-access-token` and `/account-info` are in `disabledPaths` too.** No app calls them. `disabledPaths` turns a route off over HTTP only (a 404), so the server still calls `auth.api.getAccessToken` and `auth.api.accountInfo`, and the hook above still runs for both.
- **A failed refresh is a `BAD_REQUEST` `APIError`.** `getLinkedAccessToken` turns any of them into the same "reconnect it in Settings" error.
- **Reconnecting** updates the account, and the `account.update.after` hook sets the connection back to `active`.
- **When both Better Auth issues are fixed,** delete `oauth-tokens.ts` and mark `needs-reauth` from the error Better Auth then reports.

## A plugin's server side

What the API runs for a plugin, besides the plugin's own router, is one entry in `pluginServers` (`packages/api/src/plugin-servers.ts`). The sections below cover each field.

```ts
interface PluginServer {
  onClientConnect?: (userId: string) => PluginWork;
  syncMissingDays?: (userId: string, startDate: Temporal.PlainDate, endDate: Temporal.PlainDate) => PluginWork;
  webhook?: WebhookHandler;
}

export const pluginServers: Record<PluginId, PluginServer> = { ... };
```

Every plugin ID needs an entry, so a new plugin doesn't compile until it has one. A plugin leaves out the fields it doesn't need: Apple Health's entry is empty. The cleanup before an unlink is the one piece kept elsewhere (`unlinkCleanups`), because the Better Auth hook that runs it is in `packages/auth`.

## Webhooks

One route receives every plugin's calls: `/api/webhooks/<source>` (`apps/web/server/routes/api/webhooks/[source].ts`), where `<source>` is the plugin's ID.

A handler is one function, the plugin's `webhook` in `pluginServers`. Its type is in `packages/api/src/webhooks/receive.ts`:

```ts
type WebhookHandler = (request: Request) => WebhookResult | Promise<WebhookResult>;

interface WebhookResult {
  /** Sent to the service right away. */
  response: Response;
  /** The response doesn't wait for it. */
  work?: Effect.Effect<void, unknown, AppServices>;
}
```

- **The handler gets the raw `Request`.** Services sign the exact bytes of the body, so the route never parses it first.
- **It checks the call and returns the reply.** Some services need a particular reply, such as a challenge echoed back.
- **Slow work goes in `work`.** The reply doesn't wait for it, because services stop waiting after a few seconds (Microsoft after about three) and send the call again.
- **`GET` and `POST` both reach the handler.** Some services verify a new URL with a `GET`.

The route does the rest, the same way for every source: a source that isn't a plugin ID, or a plugin with no handler, gets a 404, and `work` runs in its own trace (a `Webhook.work` span) with its failures logged as `WEBHOOK_WORK_FAILED`.

Handlers today:

| Source | Checks | Work |
| --- | --- | --- |
| `google-calendar` | The channel token header | Finds the watched calendar, clears its cache, tells the user's clients to refetch, and [syncs its rows](#keeping-the-copy-current) |
| `whoop` | WHOOP's signature over the raw body | Reads the changed record from WHOOP, fetches and stores the days it can be on for the connection of that WHOOP user, and tells the user's clients to refetch. See [`whoop.md`](./whoop.md#webhooks) |

Work usually ends with `publishToUser`, which sends a realtime event to the user's open clients. Each kind of data has its own event type in `packages/api/src/realtime/events.ts`.

Not built, because nothing needs them yet: a shared signature check (WHOOP's is the only one, so it lives in its handler; share it when a second service signs the same way), and a per-connection URL (Google, Microsoft and WHOOP name the subscription or user in the call itself).

## When a client connects

A client opens a realtime stream when the app starts and when the user comes back to it (`sync.events`, `packages/api/src/routers/sync/router.ts`). Some plugins have work to do then. Each one's is its `onClientConnect` in `pluginServers`.

- **The stream doesn't wait for it.** Each plugin's work is forked, and the work decides whether the user has anything of that plugin.
- **A failure is logged** as `PLUGIN_CONNECT_WORK_FAILED` with the plugin's ID, and stops nothing else.

Work today:

| Plugin | What it does |
| --- | --- |
| `google-calendar` | Renews the user's watch channels that are missing or close to expiry, so Google keeps calling for their calendars, and [syncs them](#keeping-the-copy-current) |
| `whoop` | Fetches the user's last few WHOOP days again, because WHOOP sends no webhook for cycle strain, energy, or steps |
| `cronometer` | Reads the user's last few days again, because Cronometer sends nothing when the diary changes |

## Plugins the phone feeds

Some data has no server API. Apple Health lives on the iPhone: the iOS app asks for HealthKit permission, reads the data, and sends it to Kompose. Such a plugin has `link: "device"` in the list.

- **No account, tokens, webhooks or unlink cleanup.** The phone calls the signed-in API.
- **One connection per user,** with a null `account_id`. `plugins.connect` creates it and changes nothing when it exists (a unique index on user and plugin where the account is null). The phone calls it once the user grants permission.
- **`days.write` stores what the phone sends:** a range of days, of any length, and the numbers of those days. For each metric in the request, they take the place of what the plugin stored for the range, in one transaction, so a day's number the phone no longer sends is deleted, and a history is stored in full or not at all. A metric with no number in the request is left alone. It sets `synced_at` and answers `NOT_FOUND` when the plugin isn't connected, so a phone stops sending after a disconnect elsewhere.
- **Connecting, writing and disconnecting each publish the `days` realtime event.** The user's other clients then read their connections and `days.list` again, so a calendar open on the web shows the numbers without a reload.
- **The data must be stored,** because the server can't fetch it again. Its `pluginServers` entry is empty.
- **`plugins.disconnect` deletes the connection,** and the rows it wrote go with it.
- **No `needs-reauth`:** HealthKit doesn't tell an app that read access was refused. Settings shows when data last arrived (`synced_at`).

### Apple Health on the iPhone

The reader is `apps/native/lib/apple-health.ts`, over a small Swift module (`apps/native/modules/apple-health`). See [`mobile.md`](./mobile.md#apple-health).

- **Connecting:** Settings on the iPhone shows Connect Apple Health. It opens HealthKit's permission sheet for the four nutrition types, then calls `plugins.connect`. HealthKit never says what the user allowed, so the connection is made either way.
- **What is sent:** each day's total of calories, protein, carbohydrates and fat eaten, which HealthKit sums across the apps that logged them. Days are the phone's own, in its time zone at the time of the sync.
- **When:** when the app opens and each time it returns to the foreground (`useAppleHealthSync`). Nothing runs in the background, so the web shows what the phone sent the last time Kompose was open on it.
- **How much:** a connection that has never received data gets everything HealthKit holds, in one write, so a failed first sync stores nothing and the next one sends it all again. After that every sync sends the last 30 days again, which picks up a late or edited entry. To send older days again, unlink and connect again.
- **An empty read deletes nothing.** HealthKit also reads as empty when the user refused access, and doesn't say which. When all four quantities read as empty, nothing is sent. When one does, `days.write` leaves that metric's stored days alone.

## Plugins that sign in with a password

Some services have no API a user can grant access to. Kompose then signs in as the user, with the email and password they type into Settings. Such a plugin has `link: "password"` in the list. Cronometer is the one today, and its code is ordinary code of its own (`packages/api/src/routers/cronometer/`); see [`cronometer.md`](./cronometer.md).

- **No Better Auth account, webhooks or unlink cleanup.** One connection per user, with a null `account_id`, like a plugin the phone feeds. `plugins.disconnect` deletes it, and the rows it wrote go with it.
- **The plugin's own `connect` route signs in first,** under `signInRateLimit`, so a wrong password connects nothing. Connecting again updates the same connection, which is how Settings reconnects one.
- **`connection.credential` holds what it signs in with,** encrypted. No route returns it: the connection contract picks its fields.
- **The key is Better Auth's.** `symmetricEncrypt` and `symmetricDecrypt` from `better-auth/crypto`, with `auth.$context`'s `secretConfig`, are what Better Auth encrypts OAuth tokens with. The ciphertext names the version of the key that wrote it (`$ba$2$…`), so rotating `secrets` in `packages/auth/src/index.ts` covers this column too: a new first entry encrypts new writes, and older entries still decrypt.
- **Retiring an old key:** a credential is rewritten, under the current key, each time the plugin signs in again. One still under a retired key can't be read; its connection becomes `needs-reauth`, and reconnecting stores it again.
- **`needs-reauth`** is also what a connection becomes when the service refuses the stored password. Nothing signs in for it again until the user reconnects.

## Adding a plugin

For a plugin that links an account:

1. Add its ID to `pluginIds`, its provider to `pluginProviders`, and its entry to `plugins`, all in `packages/plugins/src/index.ts`.
2. Add its OAuth provider to Better Auth in `packages/auth/src/index.ts`.
3. Add its entry to `pluginServers`. If the service sends webhooks, write a handler and set it as `webhook`.
4. If the service should be told when a user unlinks, add its cleanup to `unlinkCleanups`.
5. If it has work to do when a user's client connects, set `onClientConnect`.
6. If it brings a kind of data that has [tables](#data-tables), write rows into them and set `dayData` in its list entry; the calendar then shows them with no screen changes. If it fetches that data, set `syncMissingDays`. Otherwise write its router, state, and components like any other feature.
7. Add the provider's name to `PROVIDER_NAMES` in `packages/api/src/lib/linked-account.ts`.
8. Add its row to the iPhone app's `pluginSettings` (see [mobile.md](./mobile.md#settings)).

Web Settings, connections, encryption, token refresh, the webhook route, the unlink hook, and the realtime route need no changes.

## Data tables

When two plugins bring the same kind of data, both write it into one Kompose table, and screens read the table. The table is the whole contract: a screen never calls a plugin, and a second provider of that kind changes no screen.

Tasks already work this way: a task is a row in `task` wherever it came from. A Linear or Notion plugin (not planned for now) writes tasks; it doesn't get its own task list. `task` first needs columns for the connection and the outside ID, and such a plugin starts as a one-way import.

What a plugin records about a user's day has its tables, below. Calendar events have theirs in [Calendar tables](#calendar-tables).

### Day metrics and activities

| Table | One row is | Columns | Key |
| --- | --- | --- | --- |
| `day_metric` | One number about one day | `connectionId`, `date`, `metric`, `value` | `(connectionId, date, metric)` |
| `activity` | Something that happened over a stretch of time and can't be edited in Kompose | `id`, `connectionId`, `externalId`, `kind`, `date`, `title`, `startAt`, `endAt`, `details` | `id`, with `(connectionId, externalId)` unique |

The schemas are `packages/db/src/schema/day-metric.ts` and `activity.ts`.

- **Neither table names a plugin.** A row says what happened. Its connection says who measured it.
- **Rows belong to a connection** and are deleted with it, so unlinking removes the data.
- **`metric` and `kind` are text columns.** Their types come from `readingNames` in `packages/plugins/src/metrics.ts` and `activityKinds` in `activity.ts`, respectively. Adding a value requires no migration. A misspelt value fails to compile.
- **A metric has one unit,** fixed by its name, so two plugins' rows for it compare directly. There is no unit column.
- **`date` is the day the provider counts the row toward.** For an activity the times alone don't give it: a sleep counts toward the day the user woke up. A sync replaces a connection's rows a whole day at a time.
- **`externalId` is the provider's ID** for the activity. A sync updates the row it already stored, so the Kompose `id` stays the same.
- **`title` is the provider's name for it,** such as a workout's sport.
- **`details` holds what only that kind has,** checked against the kind by `activitySelectSchema`.
- **How a number or an activity is drawn** (label, color, icon) is client code, not a table.

Metrics:

| `metric` | Unit | From WHOOP | From Cronometer | From Apple Health |
| --- | --- | --- | --- | --- |
| `carbohydrates_g` | Grams eaten | None | The day's total carbohydrates | `dietaryCarbohydrates` |
| `carbohydrates_target_g` | Grams the user aims to eat | None | The day's carbohydrate target | None |
| `energy_burned_kcal` | Kilocalories used over the whole day, resting and active | The cycle's `kilojoule` | None | Not sent |
| `energy_eaten_kcal` | Kilocalories eaten | None | The day's energy | `dietaryEnergyConsumed` |
| `energy_target_kcal` | Kilocalories the user aims to eat | None | The day's energy target | None |
| `fat_g` | Grams eaten | None | The day's fat | `dietaryFatTotal` |
| `fat_target_g` | Grams the user aims to eat | None | The day's fat target | None |
| `protein_g` | Grams eaten | None | The day's protein | `dietaryProtein` |
| `protein_target_g` | Grams the user aims to eat | None | The day's protein target | None |
| `recovery_score` | 0 to 100 | The recovery's `recovery_score` | None | None |
| `sleep_duration_min` | Minutes asleep in the day's main sleep | Light, slow-wave and REM time of the main sleep | None | Not sent |
| `sleep_performance` | 0 to 100: sleep against the sleep needed | The main sleep's `sleep_performance_percentage` | None | None |
| `steps` | Step count | The cycle's `step_count` | None | Not sent |
| `strain` | WHOOP's 0 to 21 scale | The cycle's `strain` | None | None |

Apple Health sends only what WHOOP doesn't report: what the user ate, which apps such as Cronometer write into it. With both Cronometer and Apple Health connected, a day's nutrition is stored twice, and [a read defaults to Cronometer's](#two-plugins-that-report-the-same-thing). WHOOP also writes its sleep and workouts into Apple Health, so reading those from both would store each twice. If heart rate variability is added, it needs one metric per method: WHOOP reports RMSSD and Apple reports SDNN, and the two numbers don't compare.

Activity kinds:

| `kind` | `details` | From WHOOP | From Apple Health |
| --- | --- | --- | --- |
| `sleep` | `asleepMinutes` (null until the provider scores it), `nap` | A sleep record. `nap` is WHOOP's own flag | Not sent |
| `workout` | `strain` (WHOOP's scale; null from anyone else), plus `energyBurnedKcal`, `averageHeartRate`, `maxHeartRate`, `distanceMeters`, `elevationGainMeters` and `heartRateZoneMinutes`, each left out when unknown | A workout record, titled with its sport as WHOOP's app names it | Not sent |

### Reading the tables

One request reads them for every plugin: `days.list` (`packages/api/src/routers/days/`). It takes a range of days, at most 62, and returns `{ activities, metrics }` for all of the user's connections. Each row carries the `pluginId` that recorded it, and nothing else about its source.

- **A screen never asks a plugin.** The calendar draws a recovery score, a sleep band or a workout from the rows, the same way for any plugin.
- **The apps always fetch it,** so that on app start it doesn't wait for the connections to answer; a user with no such plugin gets an empty answer. They show it only while the user has a connection to a plugin whose list entry has `dayData`, and refetch it after linking or unlinking. The state is `packages/state/src/atoms/day-data.ts`: `dayMetricsByDayAtom`, `sleepsAtom` and `workoutsAtom`, over one query for the visible month with a week on each side.
- **A plugin that fetches its data** sets `syncMissingDays` in `pluginServers`. `days.list` runs it before reading, so the plugin can store days it never stored. If it fails, that is logged as `PLUGIN_READ_SYNC_FAILED` and the read answers from what is stored.
- **Realtime:** a plugin publishes the `days` event after it writes, and the apps then refetch `days.list`.

### Keeping the rows current

A plugin that fetches its data writes rows at three moments. There is no cron.

| When | What it fetches |
| --- | --- |
| Its webhook says a record changed | The days that record can be on |
| One of the user's clients connects (see [When a client connects](#when-a-client-connects)) | The last few days, at most once in 10 minutes per connection |
| A read asks for days it has never stored (its `syncMissingDays`) | Those days. The first read stores the last 90 days for WHOOP and 30 for Cronometer.|

- **A read answers from the tables.** It waits for the provider only when it asks for days never stored.
- **`connection.synced_from` is the day the stored history starts,** and null before the first sync. A read that starts before it fetches its own days first, and moves `synced_from` back when those days reach it.
- **`connection.synced_at` is when the recent days were last fetched.** It is what limits the fetch on connect.
- **After a webhook or a connect fetch,** the plugin publishes its realtime event, and the user's open clients read the tables again.
- **The rules above are shared code** (`packages/api/src/routers/days/history.ts`): `syncMissingDays` for a read, and `claimRecentSync` with `recentDays` for a connect. Each plugin chooses its backfill window, finds its eligible connections and stores the requested range.

WHOOP and Cronometer do this today; see [`whoop.md`](./whoop.md#storage-and-sync) and [`cronometer.md`](./cronometer.md). Cronometer has no webhook, so it writes at the other two moments only.

### Two plugins that report the same thing

For each day, `days.list` chooses the first available source in the user's order. A zero counts as a reading. Unranked sources follow in `pluginIds` order, which is also the default. All readings stay stored, so changes apply to past days without syncing again.

- **Nutrition** uses one food diary for calories, carbs, fat, protein and their targets. Any intake reading selects that diary. A target alone cannot select a diary. Leave gaps blank because another diary may describe different meals or goals. Apple Health supplies no targets.
- **Sleep** keeps duration and performance together because the score describes the same night's rest. Recovery is a separate assessment.
- **Steps, calories burned and strain** measure different things. Each can use a different source even when the user sets one order for all three.

Offer a choice only when multiple connected plugins have supplied eligible readings across stored days. Show partial coverage because phone permissions can differ by nutrient. A bulk edit saves one order per selection, omitting sources that don't supply it. Reset deletes those preferences. Preferences belong to the user and survive unlinking, while readings belong to the connection.

Only WHOOP sends activities. Keep all its sleeps and workouts, even when they overlap. When a second plugin sends activities, add an order per activity kind and use it to choose between overlapping records of the same kind from different plugins. A daily metric such as calories burned doesn't identify a workout.

## Calendar tables

`calendar` and `calendar_event` (`packages/db/src/schema/calendar.ts`) hold a copy of every calendar of a connected Google account. **No screen reads them yet:** the apps still read through the Google router and its [Redis cache](./caching.md). Next, the copy is compared with Google's own answers, then the apps switch to it and the Google reads and their cache go. The steps, and what Outlook will need, are in [#1152](https://github.com/NathanColosimo/kompose/issues/1152).

- **All of a calendar's history is stored,** so search can find old events. 20,000 events take about a second to store, plus Google's time to send them, and at most 30 MB.
- **A series is one row,** and so is each of its days that was changed or deleted. The other days have none. A day names its series by the provider's ID, not by a foreign key: someone can be invited to one day of a series they can't see, and to the rest of it later.
- **No copy of the provider's own event is kept.** It would more than double the table, and go out of date with the first edit made in Kompose. A save doesn't need one: Google's `events.patch` changes only the fields it is sent. What has to be copied whole, such as a series that is split in two, is read from Google at that moment.
- **Guests are stored in full,** because a patch replaces the whole list. So are reminders, for the same reason.
- **To store another field,** add its column and, once the new code is live, set every `calendar.sync_cursor` to null. The next sync reads each calendar from the start, into the rows that are already there.
- **Reminders can be out of date.** Google says that changing one doesn't change the event's `updated`, and doesn't say whether a sync reports it. Check that on a real account before a screen shows them. Google's API also gives only one list of default reminders for each calendar; the one its own apps have for all-day events isn't in it.
- **Edits will be saved to the row first,** then sent to the provider. Until then a change made in Kompose reaches the tables through Google's webhook.
- **A calendar shared as free/busy only isn't stored.** Google then [lists every day of a series by itself](https://developers.google.com/workspace/calendar/api/guides/recurringevents), with no series, and doesn't say until when. When the apps switch to the tables, they have to keep asking Google for such a calendar by date.
- **Which calendars are shown** stays a choice on each device, and isn't a column.

### Keeping the copy current

`packages/api/src/routers/google-cal/sync.ts` asks Google for what changed since the last time. There is no cron.

| When | What it syncs |
| --- | --- |
| Google's webhook says a calendar's events changed | That calendar |
| Google's webhook says the list of calendars changed | The account's calendars |
| One of the user's clients connects | The same, at most once in 10 minutes per account. This is also the first import, and the only sync of a holiday calendar, which Google can't watch |

- **A calendar's events and its `sync_cursor` are saved in one transaction,** and only if the cursor is still the one Google was asked with. So two syncs can overlap with no lock: the second to finish asks again from the newer cursor.
- **Google can refuse an old cursor** (`410`). The calendar is then read from the start, and the rows Google no longer lists are deleted.
- **A failed write is logged without its values** (`withoutValues`). Postgres puts the whole row it refused in its error's `detail`, which would put someone's event in the logs and traces.

## Later: connecting with an app password

Not built. iCloud calendar connects with an app password the user pastes. It is a `password` plugin whose form asks for that password.
