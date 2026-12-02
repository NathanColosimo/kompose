# Widgets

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
