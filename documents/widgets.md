# Widgets

Kompose has iOS Home Screen widgets and one Live Activity. They are native SwiftUI in a WidgetKit extension, built by [`@bacons/apple-targets`](https://github.com/EvanBacon/expo-apple-targets) from `apps/native/targets/widget/`. There are no Lock Screen or StandBy widgets, and nothing on Android.

| Widget | Sizes | Shows |
|--------|-------|-------|
| Up Next | small, medium | The next event or task, how soon it starts, and a Join button. Medium adds today's tasks. |
| Now | small | The block that is on, with the time left; Done and +15m for a task, Join for a meeting. Between blocks, how long you are free. |
| Today | small, medium, large | Today's tasks: a progress ring, a list you can tick, or the list under the current block. |
| To Plan | small | How many of today's tasks have no time yet, and how many are overdue. |
| Quick Add | small, medium | Opens the new-task sheet. Medium can start the task in a tag. |
| Calendar | small, medium, large | The rest of today on a time grid, three days as lists, or today on a tall grid with free time marked. |
| Agenda | small | The date and the next three blocks. |
| Week | large | Seven days as strips: where each is booked, and its open tasks. |

## How a widget gets its data

```
app ──(Keychain: server, cookie, calendars)──▶ widget extension ──POST widgets.snapshot──▶ server
```

- **The widget fetches for itself.** Each timeline reload calls [`widgets.snapshot`](#snapshot-route) and draws what comes back. The app never writes widget data, so a widget is as fresh after a week without opening the app as after a minute.
- **The app shares only the session.** `apps/native/lib/widgets.ts` writes one Keychain item (`{ serverUrl, cookie, calendars }`) into the App Group `group.com.nathancolosimo.kompose`, which the extension can read. `KomposeSession.swift` reads the same item, so the service name, key and group in the two files must match. The item is readable after the phone's first unlock and never moves to another device through a backup. The app's own session storage is untouched.
- **When it is written:** `useWidgetSync` (root layout) writes it when the user signs in or out, when the visible calendars change, and each time the app goes to the background. Each write also reloads every widget, which is how a change made in the app reaches the Home Screen.
- **Signed out**, the item is deleted and widgets say "Sign in", without a request. A fetch the server answers with 401 shows the same.
- **Offline**, a widget shows the last snapshot it saved (`Caches/snapshot.json` in the extension's container), as long as that snapshot is from today. Otherwise it says "Couldn't load".

## Timelines

One `TimelineProvider` (`Data/Timeline.swift`) serves every widget. A timeline is one snapshot read at several moments: each entry is an `Agenda` (`Data/Agenda.swift`), a pure function of the snapshot and a date that answers "what is on now", "what is next" and so on.

- **Entries:** now, and every moment one of today's blocks starts or ends. Widgets with a now line (Calendar, Week) add one every ten minutes for two hours, then every half hour. A timeline holds at most 60 entries; a day with more gets the rest at the next refresh.
- **Keep timelines small.** WidgetKit refuses a timeline whose archive passes about 10 MB (`too large timeline archive` in the device log, and the widget stays a grey placeholder). It draws every entry once for each size on the Home Screen, so a per-minute timeline fails. Text that counts down ("in 12 minutes", "45 minutes left") and the progress bar are system views that update themselves (`Agenda.relative(to:)`, `ProgressView(timerInterval:)`).
- **Refresh:** the timeline asks to be replaced after 30 minutes, and ends at midnight because today's task list is only right for that day.
- **One fetch per reload.** WidgetKit reloads every Kompose widget at once; `SnapshotStore` shares one request between them and reuses its answer for five seconds. A widget button that changes the server calls `serverChanged()`, which drops that answer and reloads every widget. An answer that arrives after that, or after signing out, is neither drawn nor saved: the widget fetches again.

## Buttons and links

- **Ticking a task, Done, +15m** are App Intents that run in the extension (`Data/TaskIntents.swift`). They call `tasks.update` with the same cookie, then reload every widget. +15m adds to the length `tasks.get` returns, because the widget's copy can be older than an edit made in the app. A recurring task changes that occurrence only.
- **Join** opens the meeting link directly (`OpenURLIntent`).
- **Everything else is a `kompose://` link** (`Data/AppLink.swift`) that the app's screens read and then clear:

| Link | Read by | Does |
|------|---------|------|
| `kompose:///(tasks)?view=today` | Tasks screen | Shows Today |
| `kompose:///(tasks)?compose=task&tag=<id>&start=<instant>` | Tasks screen | Opens the new-task sheet for today; `tag` and `start` are optional. A `start` that has passed becomes the next quarter hour |
| `kompose:///(tasks)?compose=inbox` | Tasks screen | Opens the new-task sheet with no date |
| `kompose:///(calendar)?date=YYYY-MM-DD` | Calendar screen | Opens that day |

A link doesn't replace a task that is already being edited. A small widget is one tap target, so only its buttons and the widget as a whole do something.

## Live Activity: Kompose · Now

The pin button on the Now widget puts the current block on the Lock Screen: its title, a progress bar and time left that run by themselves, and for a task Done and +15 min. Tapping the pin again takes it off.

- iOS only lets the app start a Live Activity. `PinNowIntent` and the two button intents are `LiveActivityIntent`s, which iOS runs in the app's process, so `_shared/` (compiled into both the app and the extension) holds them, the session reader and the API client.
- Nothing ends the activity when its block does: that needs a push from the server, which doesn't exist yet. After the end it reads "Time's up" until the user swipes it away or iOS removes it.
- Only the card's own buttons change it. Done and +15m on the Now widget run in the extension and can't reach a pinned activity, and it doesn't follow a task that is moved in the app. Signing out doesn't end one either: its title stays on the Lock Screen until it is swiped away, and its buttons fail.
- The Dynamic Island isn't designed for. ActivityKit requires content for it, so it shows the block's dot and a countdown.
- The first pin makes iOS ask "Allow Live Activities from Kompose?".
- Text the system updates by itself (the time left) takes all the width it is offered. `fixedSize()` on it gives the card an endless width: the Lock Screen then draws nothing, or the renderer crashes. Align it inside its frame instead.

## Design

`Design/Theme.swift` repeats the app's paper-and-ink tokens for light and dark, and tints an event color the way the app's calendar blocks do. In the Home Screen's Tinted and Clear looks iOS keeps only opacity, so the theme switches to white at different strengths. Titles are Sentient (the two font files are symlinks into `assets/fonts`), labels and numbers the system font.

## Files

| Path (under `apps/native/targets/widget/`) | Purpose |
|------|---------|
| `expo-target.config.js`, `Info.plist` | The extension target: bundle ID suffix `.widgets`, iOS 18 |
| `KomposeWidgets.swift` | The widget bundle |
| `_shared/` | Session, API client and Live Activity intents, compiled into the app too |
| `Data/` | Snapshot models, `SnapshotStore`, `Agenda`, the timeline provider, intents, links, sample data |
| `Design/` | Theme, formatting, shared views, the time grid |
| `Widgets/` | One file per group of widgets |

Adding or removing a file under `_shared/` needs `expo prebuild`; other files are picked up as they are.

## Building and testing

- The extension is part of the normal iOS build. Run `bunx expo prebuild -p ios` after changing `expo-target.config.js`, `app.json` or `_shared/`.
- Widgets only show on a real build. Add them from the Home Screen's widget gallery on a simulator; the gallery draws `Data/Sample.swift`.
- The extension's log is in the device log under the process `KomposeWidgets`; WidgetKit's own messages are under `chronod`.
- On a simulator, a widget tapped by a script (`axe`, XCTest) keeps its old picture, with the tapped button dimmed, until the next touch. Apple's Reminders widget does the same, so check the result after swiping the page away and back.
- The Lock Screen card is drawn by `WidgetRenderer_Activities`. When it is missing, look for that process's crash report in `~/Library/Logs/DiagnosticReports`.
- **Releasing:** the extension is a second bundle ID (`com.nathancolosimo.kompose.widgets`) and the App Group is a new capability on both. Both need the one-time credentials run in [`ci-cd.md`](./ci-cd.md#eas).

## Snapshot route

The iOS Home Screen widgets are native SwiftUI and can't run the apps' TypeScript rules. They fetch one JSON, `POST /api/rpc/widgets/snapshot`, with the app's Better Auth session cookie. The server applies the same rules the apps use and returns values that are ready to draw.

| File | Purpose |
|------|---------|
| `packages/api/src/routers/widgets/contract.ts` | Input and output schemas |
| `packages/api/src/routers/widgets/router.ts` | The handler: reads tasks, tags and Google data |
| `packages/api/src/routers/widgets/snapshot.ts` | `buildWidgetSnapshot`, the pure composition, and `snapshotWindow` |

The route uses `requireAuth` and `globalRateLimit`. It is a read: it writes nothing but the Google Calendar caches the apps' reads also fill.

### Input

```ts
{
  timeZone: string, // the phone's IANA zone; days and "today" are in it
  calendars: { accountId: string; calendarId: string }[] | null,
}
```

- `calendars` is the app's visible-calendar choice. `null` means every calendar of every linked Google account, the app's default before a choice is saved. `[]` shows no calendars.
- An entry for an account that is no longer linked, or a calendar that no longer exists, is skipped.
- An unknown `timeZone` is a `BAD_REQUEST`.

### Output

Plain JSON: strings, numbers, booleans, null, arrays and objects. oRPC's RPC protocol wraps both bodies: the request is `{ "json": <input> }` and the response `{ "json": <output> }`, with no `meta` because nothing in them needs one. Every moment is a UTC instant to the second (`2026-12-02T18:04:11Z`), with no fractional seconds, because Swift's default ISO 8601 parser rejects them.

```ts
{
  generatedAt: string,
  timeZone: string,
  days: Day[],   // exactly 7, today first
  tasks: Task[], // today's list, in the Tasks tab's order
  tags: { id: string; name: string; color: string | null }[],
}
Day = {
  date: string, // "YYYY-MM-DD" in timeZone
  allDay: { id: string; title: string; color: string | null }[],
  blocks: Block[],
  openTaskCount: number,
}
Block =
  | { kind: "event"; id: string; title: string; start: string; end: string; color: string | null;
      location: string | null; meeting: { label: string; url: string } | null }
  | { kind: "task"; id: string; title: string; start: string; end: string; color: string | null;
      done: boolean }
Task = {
  id: string, title: string,
  section: "overdue" | "unplanned" | "planned" | "done",
  start: string | null,
  durationMinutes: number,
  color: string | null,
}
```

- `blocks` are the timed Google events and the scheduled tasks (start date and start time, done ones included) that touch the day, sorted by start, then end. A block that crosses midnight is in both days with its real start and end; the widget clips it.
- An event's `id` is `accountId:calendarId:eventId`, so the same event on two accounts is two blocks. A task block's `id` is the task's ID. IDs are unique within a day; a block or all-day event that spans several days has the same `id` in each.
- `allDay` are Google events with dates and no times. The end date is exclusive.
- `color` is a hex color or null. For an event it is the color the calendar draws: the event's own color from the account's palette, else its calendar's, softened to a pastel. For a task it is the swatch of its first tag that has a color. The widget tints it for light and dark itself.
- An event with no title has the title `(No title)`, as in the apps.
- `location` is the trimmed place, and `meeting` the link the apps' Join button opens. The apps show the meeting's label when there is one, else the place.
- A task block ends `durationMinutes` after it starts. The apps draw a task shorter than 15 minutes as 15.
- `openTaskCount` counts tasks that aren't done and whose start date is that day, with or without a time.
- `tasks` are the sections of the Tasks tab's Today list, in its order (overdue, unplanned, planned, done). Inside a section they keep the order of `tasks.list`: newest created first.
- `tags` are in the order of `tags.list`: by name.

### When Google can't be read

Tasks matter without calendars, so a Google failure never fails the snapshot:

- A user with no Google account gets days with only tasks.
- An account whose calendar list or palette can't be read (it needs reconnecting, or Google is down) is left out. A calendar whose events can't be read is left out.
- A read that takes longer than 6 seconds counts as failed. A calendar's events are read after its account's calendar list, so the two together stay under the 15 seconds the widget waits for the whole snapshot.
- Each one logs `WIDGET_SNAPSHOT_READ_FAILED` with the account and calendar.
- Cached data needs no token, so an account that needs reconnecting still shows what is cached.

The response doesn't say that something was left out.

### Shared rules

The route and the apps call the same functions. Each lives in the lowest package both can import (`@kompose/state` depends on `@kompose/api`, so the API can't import it).

| Rule | Where |
|------|-------|
| Task sections and their order: `deriveTaskPresentation`, `TODAY_SECTION_ORDER` | `packages/api/src/routers/task/presentation.ts` |
| Tag swatches: `tagSwatch`, `taskTagSwatch` | `packages/api/src/routers/tag/colors.ts` |
| All-day or timed, and which days an item touches: `googleEventSpan`, `daySegment` | `packages/api/src/lib/calendar-days.ts` |
| Google event colors: `normalizeGoogleColors`, `resolveGoogleEventColors`, `pastelizeColor` | `packages/google-cal/src/colors.ts` |
| Meeting links: `extractMeetingLink` | `packages/google-cal/src/meeting.ts` |
| Cached Google reads: `readCalendars`, `readColors`, `readEvents` | `packages/api/src/routers/google-cal/client.ts` |

The web calendar has its own code for which days an event touches (`days-view.tsx`). Only the native calendar and the snapshot share `calendar-days.ts`.

### Events window

The route reads each calendar's events from the start of today to the start of the day seven days later, in `timeZone` (`snapshotWindow`). See [`caching.md`](./caching.md) for the cache keys.

### Tests

- `snapshot.test.ts` calls `buildWidgetSnapshot` with a fixed clock.
- `router.test.ts` runs the route against a scratch Postgres (`DATABASE_URL`), with Redis, tokens and Google faked.
