# WHOOP

WHOOP is a plugin ([plugins.md](./plugins.md)) that brings recovery, strain,
sleep and workouts. The server fetches cycles, recoveries, sleeps and
workouts from the WHOOP Developer API v2, groups them by day, and stores
them in `day_metric` and `activity`. WHOOP has no route of its own: the apps
read the rows with `days.list`, and nothing on the calendar is specific to
WHOOP. The client is `packages/whoop`; the service is
`packages/api/src/routers/whoop/service.ts`.

## OAuth & Account Linking

- Provider ID: `whoop`
- Scopes: `read:profile`, `read:sleep`, `read:workout`, `read:recovery`, `read:cycles`, `offline`
- WHOOP only links. It can't sign anyone in or create a Kompose user; see [Sign-in providers in `plugins.md`](./plugins.md#sign-in-providers)
- `getUserInfo` callback fetches `/developer/v1/user/profile/basic` during the OAuth flow to populate the user's name and email
- Configured in `packages/auth/src/index.ts` under `genericOAuth`

Linking is `linkSocial({ provider: "whoop" })` on the shared social callback
route. Register `https://kompose.dev/api/auth/callback/whoop` in the
[WHOOP Developer Dashboard](https://developer.whoop.com/), and
`https://local.kompose.dev/api/auth/callback/whoop` for development. PKCE
stays on.

WHOOP refresh tokens work once. `packages/auth/src/oauth-tokens.ts` refreshes
every plugin account's tokens under a row lock, so two requests can't spend the
same one; see [Tokens in `plugins.md`](./plugins.md#tokens). A WHOOP refresh
must also ask for `scope=offline` to get a new refresh token, which is
`refreshTokenParams` on the WHOOP provider in `packages/auth/src/index.ts`.
`oauth-tokens.test.ts` covers the lock against a real Postgres; it skips without
`DATABASE_URL`, so it only runs locally.

## API client

- Lists follow `next_token`, 25 a page (the API's maximum).
- Every response is checked against a Zod schema with `.loose()`, so a field
  WHOOP adds doesn't fail a parse.

## Day Grouping Model

WHOOP cycles are physiological days that run from sleep-to-sleep (typically ~11pm to ~11pm). The `groupRawDataByDay` function uses a **cycle-centric** approach to assign data to calendar days:

1. Index recoveries and sleeps by `cycle_id`
2. For each cycle, find its associated recovery, sleeps (including naps), and workouts (by time overlap)
3. Determine the **display day** from the primary sleep's end time (the wake-up moment)
4. Assign the entire bundle (cycle + recovery + sleeps + workouts) to that day
5. Active cycles (no sleep yet) fall back to the current date in the cycle's timezone

This matches the WHOOP app presentation: when you open the app on March 14, you see recovery from waking up that morning, strain accumulated during the day, and last night's sleep.

### Why sleep end, not cycle start?

Cycles start when you fall asleep (~11pm), which is the **previous** calendar day. Using `cycle.start` would assign all data one day too early. Sleep end (wake-up time) is the morning of the correct calendar day.

## Storage and sync

WHOOP's data is stored in Postgres, in the two tables every plugin of this kind writes: `day_metric` and `activity` (see [Data tables in `plugins.md`](./plugins.md#data-tables)). The apps read them with `days.list`.

What one WHOOP day becomes (`toRows` in `service.ts`):

| WHOOP | Row |
| --- | --- |
| The cycle's `kilojoule` | `day_metric` `energy_burned_kcal` |
| The cycle's `strain` | `day_metric` `strain` |
| The cycle's `step_count` | `day_metric` `steps` |
| The recovery's `recovery_score` | `day_metric` `recovery_score` |
| The primary sleep's asleep time and `sleep_performance_percentage` | `day_metric` `sleep_duration_min` and `sleep_performance` |
| Each sleep and nap | `activity` of kind `sleep`, with `asleepMinutes` and `nap` |
| Each workout | `activity` of kind `workout`, titled with its `sport_name` as WHOOP's app shows it (`weightlifting_msk` is "Weightlifting", `functional_fitness` is "Functional Fitness"). Its details: `strain`, `energyBurnedKcal` (its `kilojoule` in kilocalories), `averageHeartRate`, `maxHeartRate`, `distanceMeters`, `elevationGainMeters` (`altitude_gain_meter`) and `heartRateZoneMinutes` (minutes in zones 0 to 5). Any but strain is left out when WHOOP has none |

Every row's `date` is the display day from the grouping above. A number WHOOP hasn't scored yet has no row.

[WHOOP step counts](https://developer.whoop.com/docs/developing/user-data/cycle/#step-count) cover the physiological cycle. The existing `read:cycles` scope covers them. A missing, null, or invalid count produces no steps row. A count of zero is stored.

`WhoopService.sync` fetches a range of days from WHOOP and stores them in place of what was stored for those days, in one transaction. A record WHOOP no longer has goes with it. It runs at three moments:

| When | Days |
| --- | --- |
| A connection's first read | The last 90 days |
| A read asks for days before `connection.synced_from` | The read's own days |
| A [webhook](#webhooks) says a record changed | The days that record can be on |
| One of the user's clients connects (`syncRecent`) | The last three days, at most once in 10 minutes per connection |

- **A read of stored days asks WHOOP nothing.** Only a read before `synced_from` waits for WHOOP.
- **`synced_from` moves back only when a read's days reach it.** Paging back month by month does that, because the calendar's windows overlap. A jump to a date years back fetches that window alone, and fetches it again on each read, until the history reaches it. Filling the whole gap in one request could mean years of records.
- **The fetch on connect is the catch-up.** WHOOP sends no webhook for changes to cycle strain, energy, or steps. A webhook for a sleep, recovery, or workout updates these metrics too if it refreshes the same day. The app reconnects when the user comes back to it, and every 11 minutes while it stays open.
- **The 10-minute limit** is `connection.synced_at`. WHOOP limits the requests an app makes in a day, and a user switching windows would spend them.
- **The fetch window is a day wider than the days asked for,** on both sides: a cycle starts the evening before its day, and the user can be east or west of UTC. Days at the edges of the window come back incomplete, so only the days asked for are stored.
- **Unlinking deletes the rows** with the connection.
- **Each record lands on one day.** A workout that two cycles' windows both cover stays with the first.

## Webhooks

WHOOP calls `POST /api/webhooks/whoop` when a workout, sleep or recovery of a linked user is updated or deleted (`packages/api/src/webhooks/whoop.ts`). Without it, new data shows up only at the next fetch on connect.

- **Setup:** add `https://kompose.dev/api/webhooks/whoop` under Webhooks in the [WHOOP Developer Dashboard](https://developer-dashboard.whoop.com/), with model version `v2`. One URL covers every user who linked WHOOP. There is no call to register or renew it.
- **Check:** WHOOP signs each call with the app's client secret: `base64(HMAC-SHA256(X-WHOOP-Signature-Timestamp + raw body))` in `X-WHOOP-Signature`. A call that doesn't match gets a 401.
- **Work:** the call carries the WHOOP user ID, the event type, and the ID of the record that changed, not its day. `WhoopService.dataChanged` finds the connection of that WHOOP user, fetches and stores the days the record can be on, and publishes a `days` sync event. Clients then read their WHOOP days again, from the stored rows.
- **Which days:** for an `updated` event it reads the record from WHOOP (`getWorkout`, or `getSleep` for a sleep or recovery event, since a recovery event carries its sleep's ID) and syncs from the day before the record starts to the day it ends, in the record's own time zone. A workout this afternoon syncs yesterday and today. A record lands on its cycle's wake-up day, which is the day it starts or the day before, and a new sleep also closes the cycle before it.
- **A record that can't be read from WHOOP:** a `deleted` event (the record is gone), or a lookup that fails (logged as `WHOOP_CHANGED_RECORD_LOOKUP_FAILED`). Its days then come from the stored row with that record's ID: the row's day and the day before. A record that was never stored changes nothing.
- **A record that an edit moved to another day:** the stored row's days are fetched as well as the record's new ones, so the day it left loses its old numbers.
- **Missed and repeated calls:** WHOOP doesn't promise delivery, and can send a call twice. WHOOP recommends a reconciliation job for missed calls; here the fetch on connect does that job for the last three days. A repeat only stores the same rows again, so `trace_id` isn't checked.
- **Calls that arrive together:** WHOOP sends a sleep's and its recovery's calls at the same moment, so two syncs of the same days run at once. Both write with upserts.
- **Unlinking revokes the user's access at WHOOP** (`DELETE /developer/v2/user/access`), as WHOOP asks apps to do. WHOOP then stops sending calls for that user. It is WHOOP's [unlink cleanup](./plugins.md#unlinking): if the revoke fails, it is logged as `PLUGIN_UNLINK_CLEANUP_FAILED` and the unlink goes on; a call for a WHOOP user nobody has linked does nothing.

## On the calendar

The components draw day metrics and activities from any plugin
(`packages/state/src/atoms/day-data.ts`).

- **Time asleep is not in the day header:** the sleep's band shows it.
- **A sleep band takes no part in the collision layout.** A workout block
  does, alongside events and tasks.
- **Across midnight**, a sleep, a workout or a Google event is drawn in each
  day's column, clamped to midnight. Every column checks every loaded sleep
  and workout. A task stays on its start day.
- A workout's numbers are formatted for web and mobile by
  `packages/state/src/workout-stats.ts`, in miles and feet for a US locale.

## Settings

WHOOP gets the same Settings section as every plugin ([plugins.md](./plugins.md#settings)): name and email stored on its connection, and Unlink. Settings hides Link account after the first WHOOP account is linked. The server accepts additional WHOOP accounts.
