# Cronometer Integration

Shows what the user logged in Cronometer on the calendar: each day's calories, protein, carbohydrates and fat.

Cronometer is a [plugin that signs in with a password](./plugins.md#plugins-that-sign-in-with-a-password). It writes [day metrics](./plugins.md#day-metrics-and-activities), so the calendar draws its numbers with no code of its own.

## No public API

Cronometer has no API a user can grant access to. Kompose calls the one Cronometer's phone app calls (`https://mobile.cronometer.com/api/v2/`), as the open-source [cronometer-api-mcp](https://github.com/rwestergren/cronometer-api-mcp) project worked it out. Every request says it comes from that app.

- **It can change without notice.** A change shows up as `PLUGIN_READ_SYNC_FAILED` or `PLUGIN_CONNECT_WORK_FAILED` with a `CronometerApiError`, and the calendar keeps showing the days already stored.
- **Only the user's own diary is read,** with the user's own login.

## Packages

```
packages/cronometer/                     The API client: sign in, read a day
packages/api/src/routers/cronometer/     The connect route and the sync service
```

## API client

`packages/cronometer/src/client.ts`:

| Function | Requests | Answers |
| --- | --- | --- |
| `signIn({ email, password })` | `POST /api/v2/login` | A session: the user's Cronometer ID and a session key |
| `readDay(session, day)` | `POST /api/v2/get_diary` | The day's totals and targets, or none when no food was logged |

- **Totals come from the diary's `summary.consumed`:** `total` (kilocalories), `protein_g`, `carbs_g` and `fat_g`. Checked against a real account, they equal the totals of the day's servings. A day with food but no summary fails the read, so the day keeps its stored numbers.
- **Targets come from the diary's `summary.macros`:** `energy`, `protein`, `carbs` and `fat`, the day's goals as Cronometer sets them. They are stored as the `_target` metrics, only for days with food, and the web's day popover shows each next to what was eaten.
- **A refused request is HTTP 200** with `{"result":"FAIL","error":"…"}`. There are no error codes, so the client tells failures apart by that sentence: `Invalid email or password`, `TOTP_CODE_REQUIRED`, `Authentication Failed` (the session ended). Any other refusal is a `CronometerApiError`.
- **`timezone` is null in the sign-in request on purpose.** A value there replaces the time zone on the user's Cronometer account.
- **Each request gives up after 15 seconds,** so a sign-in that holds the connection's row (see below) can't hold it longer.
- **Two-factor authentication isn't supported.** Signing in answers with a message that says so.

## Connecting

Settings asks for the Cronometer email and password and calls `cronometer.connect`.

1. The route signs in to Cronometer. A refused password is a `BAD_REQUEST` with a message for the user, and connects nothing.
2. It stores the connection with the email, and the password, session key and Cronometer user ID [encrypted in `connection.credential`](./plugins.md#plugins-that-sign-in-with-a-password).
3. It publishes the `days` realtime event, so the user's clients read their connections and days again.

The password is kept because sessions end: Kompose signs in again with it, without asking the user.

## Storage and sync

`CronometerService` (`packages/api/src/routers/cronometer/service.ts`) follows [Keeping the rows current](./plugins.md#keeping-the-rows-current).

| When | What it reads |
| --- | --- |
| A read asks for days never stored | Those days. The connection's first read stores the last 30 days |
| One of the user's clients connects | The last few days, at most once in 10 minutes |

- **A sync replaces the days it read,** so a day the user emptied in Cronometer loses its numbers.
- **Days are read four at a time,** one request each. The first read stores 30 days and not WHOOP's 90 because the calendar's first read waits for it.
- **When the session has ended,** a sync signs in again once, stores the new session, and reads the days again. It holds the connection's row while it signs in, so syncs whose session ended together sign in once: the others wait, then use the session it stored, or stop if Cronometer refused the password.
- **When Cronometer refuses the stored password,** the connection becomes `needs-reauth`. Syncs then skip it: Cronometer locks an account out for a while after a few refused sign-ins, which would also lock the user out of the app. Settings shows Reconnect.
- **Days are the user's own,** as Cronometer's diary counts them.

## With Apple Health

Cronometer can also write nutrition into Apple Health, which the [Apple Health plugin](./mobile.md#apple-health) reads. With both connected, `days.list` answers with [Cronometer's numbers](./plugins.md#two-plugins-that-report-the-same-thing).
