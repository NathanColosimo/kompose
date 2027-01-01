# Shared state (`packages/state`)

The Jotai atoms, TanStack Query hooks and pure helpers the web app and the
iPhone app share. Each app wraps itself in `StateProvider`, which sets the
storage adapter (web `localStorage`, native SecureStore), the oRPC client
and the QueryClient. This note holds the rules that aren't obvious from a
file's own comments.

## Session and sign-out

- **The first queries run alongside the session check.** The web dashboard is
  drawn, and asks for its data, while the session is still pending.
  A signed-out visitor's requests fail as oRPC `UNAUTHORIZED`; the web query
  client neither retries nor toasts these, and the layout redirects to
  `/login`. The same error with a session loaded means the session ended, so
  the query client refetches it and the layout redirects.
- **Sign-out on the web is a full page load of `/login`**, not a client
  navigation. The Jotai store and the query client live as long as the page,
  and `queryClient.clear()` does not empty a Jotai query atom: it keeps the
  last result it read. A full load starts the next sign-in with a new store
  and client. The same goes for a session that ended elsewhere. The [iPhone
  app](./mobile.md#auth--rpc) replaces both when the user changes.

## Calendars shown

- **No saved choice means every calendar.** Missing persisted state stays
  `null` ("no explicit preference yet"), and all loaded calendars count as
  visible, so a calendar added later shows too.
- **Deriving never rewrites the saved choice.** A saved selection is
  filtered against the linked accounts once the connections have loaded, and
  against an account's calendars only after that account's calendar-list
  query succeeds. Failed or pending lists keep their saved IDs in the live
  selection.
- **Startup storage reads never overwrite a preference the user has already
  changed** (`storage.ts`). The calendar selection is ready at once on a
  user write.
- **Requests go out together on app start.** Until the connections answer,
  calendar lists load for the accounts in the saved choice, so they are
  requested alongside the connections, not after them. Day data does the
  same. The Google accounts come from the plugin connections
  (`googleAccountsDataAtom`), so the calendar and Settings share one
  request. An account's `accountId` here is Google's ID for it, as in every
  calendar request ([caching.md](./caching.md#account-id-invariant)).
- `googleCalendarsLoadingAtom` is true until the connections, each Google
  account's calendars, and the saved choice have loaded once.

## Events

- **One query per calendar and month** (`eventWindowsAtom`,
  `use-google-events.ts`): each month the visible days ±7 touch. Every view
  within a month shares its query, and the page after the visible one is
  already loaded. An event crossing a month boundary comes back in both
  months and is deduped by ID.
- **A save that keeps its editor open passes `HeldSave`**
  (`use-google-event-mutations.ts`): a `failureMessage`, reported through
  `reportHeldSaveFailure`, and for an update `optimistic: false`, so the
  event isn't moved under the editor mid-save.
- **What changes the cache before the server answers:** only a one-off
  create, an unheld update of one occurrence, and a delete. A failure takes
  back only that change (the stand-in; each list's old copy, where the edit
  still shows; the removed event, to the lists it left), so what a refetch
  brought meanwhile stays.
- **A move to another calendar changes nothing in the cache first**
  (`use-move-google-event-mutation.ts`), then refetches both calendars'
  events and series.
- **After every write the calendar's series masters are invalidated too**
  (`invalidateGoogleEventQueries`), so the next save never reads a stale
  rule.
- **Repeat rules** are parsed and written with `rrule-temporal`, given the
  app's `temporal-polyfill`. The editors keep Google's date-only UNTIL
  values and every rule part they don't edit, and moving an event doesn't
  rewrite its rule. Which scopes a save can use, and what a series save
  sends, is in
  [mobile-event-editor.md](./mobile-event-editor.md#repeating-events); the
  functions (`recurrence-scope-options.ts`, `series-edit.ts`) are shared
  with the web.
- **`moveEventStart`** (`temporal-utils.ts`) keeps an event's length when
  its start moves, in real time when given the zone, so over a clock change
  too. A start the clocks skip comes back as the time it lands on.

## Day data

`atoms/day-data.ts` reads what the user's plugins recorded about the
visible days (`days.list`, [plugins.md](./plugins.md#data-tables)).

- Linking or unlinking refetches it (`refreshDayData`), since a
  connection's days are stored and deleted with it.
- On the web the day headers keep their stats row while the user has a
  connection to a plugin with `dayData` (`hasDayDataAtom`), so the grid
  doesn't move when paging to days without data. The iPhone app sizes the
  row to the days in view (`useStripRowHeight`).

## Overlapping blocks

`collision-utils.ts` lays out overlapping calendar items for both apps.

Both grids cap simultaneous starts at four columns and use fewer in narrow days. The overflow count takes no room from the cards: on the web it sits at the day's right edge, on the phone over them.

- **Web:** an item that starts within 15 minutes of one it overlaps sits
  beside it. A later one stacks on top, indented one level, so a long block
  keeps its width and a line of every title shows.
- **Phone** (`stacks: false`): nothing stacks. Overlapping items take lanes
  side by side, at most `maxColumns`: each item, as they start, takes the
  first lane free at its start, and one that finds none is `hiddenBy` the
  last lane's item there, for that item's "+N"
  ([mobile.md](./mobile.md#blocks)).
- `soft-hyphens.ts` (`withSoftHyphens`) is the web's: long words in narrow
  blocks that allow wrapping break with a hyphen, three letters kept on each
  side. The phone has its own ([mobile.md](./mobile.md#blocks)).

## Today and now

`todayPlainDateAtom` and `nowZonedDateTimeAtom` refresh on the minute and on
window focus or visibility (`use-today-tick.ts`, mounted in
`StateProvider`). Read them, not `Temporal.Now`, for anything that must
change at midnight or as time passes (overdue, the now line).

## Realtime

`use-realtime-sync.ts` is the shared SSE hook. On the first event of any
stream the client tries again whatever failed to load, as an app opened
offline has nothing. The first stream needs no other catch-up; on each
replacement the client also refreshes tasks, tags, calendars and day data to
cover missed changes. See
[the connection lifecycle](./services.md#sse-realtime-sync).

**An app skips the live update of its own task save.** Every request carries
the running app's `CLIENT_ID`, and the `tasks` event names it. So each save of
a task has to be sent until it's answered and end in `refreshAfterLastWrite`
(`TASK_WRITE`), or that app never gets what the server made of it.

**TanStack Query's online flag means "Kompose can be reached".** When the
stream fails and a small read gets no answer either, the hook turns it off, and
the next stream turns it on. Meanwhile reads and writes wait, and go on by
themselves after. A write that must not wait unseen has `networkMode: "always"`:
it's tried once and says so if it fails.

## Saving a task

A change shows at once and is sent until the server answers. Only a refusal
takes it back, and that message offers to try again, since the editor has
closed by then. One to "this and following" shows only once it's saved.

- **The same change can arrive twice,** when its first answer was lost. So the
  app picks the IDs of new tasks and blocks, and the server makes each only
  once. Moving "this and following" isn't covered: the second time says "Task
  not found", though it's saved.
- **Nothing unsent is kept on the device.** Closing the app loses it. The web
  and desktop apps ask first; iOS gives an app no chance to.
- **Sent late, it wins** over a newer change to the same field from another
  device. Telling them apart would take a version on each task.

## Subtasks

A subtask is an ordinary task whose `parentTaskId` points at another task.
Checklist items are something else: entries in the task's `checklist`
column, with no dates or status of their own.

- **One level, never repeating, same user.** Recurrence would copy one
  parent's subtasks into every occurrence, so it is refused both ways.
- **Dates:** a subtask's start and due dates each fall within the parent's,
  inclusive, and an end the parent leaves unset doesn't bound. The rule is in
  `@kompose/api/routers/task/subtasks`, which the server and both apps
  import, so an editor can refuse what the server would. A task split into
  blocks is held by them instead of its start
  ([task-blocks.md](./task-blocks.md)).
- **A write never moves or completes subtasks unless it asks.** A parent's
  new dates that leave subtasks outside are refused unless the update sends
  `moveSubtasksInside: true`, and `completeOpenSubtasks: true` on an update
  that leaves the parent done finishes its open subtasks. The apps ask the
  user first, from the cached tasks. Saying no still saves what was typed in
  an editor, which has closed by then. A subtask's status never changes its
  parent's.
- **Order:** `subtaskPosition`, then `createdAt`. A new subtask keeps the
  default 0 and `tasks.reorderSubtasks` writes positions below zero, so
  subtasks added after a reorder follow the reordered ones.

## Repeating tasks

`tasks.list` returns the days of a repeating task as ordinary tasks. The
server works them out on each read
(`packages/api/src/routers/task/series.ts`); only these have a row in `task`,
all with the series' `seriesMasterId`:

- **A rule** (`recurrence` set, never in a list itself): the repeat from its
  `startDate` on, and what each day copies. An edit to this and following
  days ends the rule the day before and starts another in the same series, or
  in a new one if the pattern or the dates change.
- **A changed day** (`originalDate` set): one that was edited, ticked, moved
  or deleted (`skipped`). It replaces the day of its series it stands for.

What the rest of the code can count on:

- **A day's ID never depends on having a row:** it is the series' ID with
  the date for its last eight digits (`dayId`), so ticking a day keeps its
  ID.
- **A list goes 52 days of the repeat back and 52 ahead.** Every day comes
  with the list the apps keep, so a longer window costs the phone: ten daily
  tasks a year ahead were 4,190 tasks. Past that, a calendar works the days
  out itself from the rules. When it asked for them as it was paged, an arrow
  key held down got ahead of the answers and weeks came up blank.
- **The rules come in the same answer as the list.** The list starts with a
  rule's first 52 days even when they are far off, so with an older or newer
  set of rules, days would be missing or show twice.
- **This and following** changes only the fields that differ from the edited
  day, since an app that hasn't updated yet sends all of them. A new pattern
  replaces the later days but keeps those changed on their own
  (`isException`).

## Checklists on repeating tasks

- **A tick belongs to its occurrence.** Ticking or unticking saves there and
  asks nothing. New text, order or number of items is an edit like any
  other, and asks how far it goes.
- **Another occurrence starts unticked.** The server unticks every item it
  copies. An edit that leaves the items and the repeat pattern alone copies
  none, so each later occurrence keeps its own list.

## Task presentation rules

`deriveTaskPresentation(task, ctx)` is the one
place that decides where a task shows: its Inbox membership, its section for
a date, and where search opens it. Date sections, tag sections and search
all read it.

- **Inbox:** unfinished tasks without a start date, also one day of a repeat
  that was taken off its day, and legacy rows with an orphaned start time.
  Inbox membership is independent of date sections: a past-due Inbox task
  also appears in today's Overdue.
- **Overdue:** unfinished tasks with a due date before today, or a scheduled
  end (`startDate` + `startTime` + duration, in the user's time zone)
  strictly before now. A due date of today is not overdue. Overdue takes
  precedence over Planned and Unplanned only in the date view for real
  today; past and future date views have no Overdue section.
- **Planned:** unfinished tasks with a start date matching the selected date
  and a start time.
- **Unplanned:** unfinished tasks with a matching start date and no start
  time.
  - Today also carries forward older untimed tasks unless overdue. Of a
    repeating task, only a day that was moved (not on its `originalDate`):
    one with a tick or a note comes back on its next day.
  - Today's Unplanned also holds every unfinished task due today that no
    other Today section holds, whatever its start date, so a task due today
    is in Today exactly once.
- **Done:** completed tasks whose `completedAt` falls on the selected local
  date. A done task without one is in no date's Done. The server sets
  `completedAt` only when the status changes, so editing a done task keeps
  it on its day.
- **Tags:** Todo is every unfinished non-overdue task in the tag, whatever
  its date; Done is every completed one. Tag lists exclude the days of a
  repeat, but not one without a date.
- **Search destinations** don't depend on the selected date. Calendar wins
  for a task with both scheduling fields, then Inbox. Other overdue tasks
  open today's sidebar with an explicit date, before their own start date is
  considered. Remaining unfinished dated untimed tasks open their own date.
  Completed untimed tasks open their local completion date, the same date
  used by Done.
- **Order:** `tasks.list` gives it: newest created first, each task's subtasks
  right under it. Lists keep it, so an edit never moves a row. Overdue sorts by
  the earliest due-date midnight or scheduled start, Planned by start time, a
  tag's Todo by due date then start date (nulls last), and its Done by newest
  completion. In Overdue and Todo a subtask stays under its task.

`bun test` in `packages/state` covers the 64 combinations of start date,
start time, due date and completion, each across past, today and future
selected dates, plus recurrence, overdue boundaries, DST and ordering. Add a
case there when a rule changes.
