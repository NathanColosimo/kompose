# Shared state (`packages/state`)

The Jotai atoms, TanStack Query hooks and pure helpers the web app and the
iPhone app share. Each app wraps itself in `StateProvider`, which sets the
storage adapter (web `localStorage`, native SecureStore), the oRPC client
and the QueryClient. This note holds the rules that aren't obvious from a
file's own comments.

## Session and sign-out

- **The first queries run alongside the session check.** While the web
  dashboard waits for the session, `DashboardQueries`
  (`apps/web/src/components/dashboard-queries.tsx`) subscribes to its first
  queries (tasks, tags, plugin connections, calendars, events, day data).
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
  back only that change (the new event; each list's old copy, where the edit
  still shows; the removed event, to the lists it left), so what a refetch
  brought meanwhile stays.
- **A new event has its Google ID from the start** (`newGoogleEventId`), so
  a drag or an open editor points at the same event before and after Google
  has it. A change to an event waits for its earlier ones, the create
  included (`afterEarlierWrites`). If the create fails meanwhile, the change
  isn't sent, and only the create's failure is told. Any change after that
  sends the create again first: Google may have made the event and only the
  answer was lost, and the same ID makes no second one.
- **A list read while one of the calendar's events is being saved is
  dropped** (`use-google-events.ts`): it can be from before the change, and
  would undo it on screen. So every write must read the list again once
  it's done.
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

- One month-anchored query with ±7 days of padding, only while the user has
  a connection to a plugin with `dayData` (`hasDayDataAtom`). The previous
  month stays on screen while the next loads.
- Linking or unlinking refetches it (`refreshDayData`), since a
  connection's days are stored and deleted with it.
- On the web the day headers keep their stats row while `hasDayDataAtom` is
  true, so the grid doesn't move when paging to days without data. The
  iPhone app sizes the row to the days in view (`useStripRowHeight`).

## Overlapping blocks

`collision-utils.ts` lays out overlapping calendar items for both apps.

Both grids cap simultaneous starts at four columns and use fewer in narrow days. The overflow count sits over the cards so it never shrinks them.

- **Web:** items that start within 30 minutes of a group's first one sit
  side by side in it. A later one stacks on top, indented one level, so a
  long block keeps its width and its title shows. Nothing is covered before
  15 minutes of it shows.
- **Phone** (`stacks: false`): nothing stacks. Overlapping items take lanes
  side by side, at most `maxColumns`: each item, as they start, takes the
  first lane free at its start, and one that finds none is `hiddenBy` the
  last lane's item there, for that item's "+N"
  ([mobile.md](./mobile.md#blocks)).
- `soft-hyphens.ts` (`withSoftHyphens`) is the web's: long words in narrow
  blocks break with a hyphen, three letters kept on each side. The phone
  has its own ([mobile.md](./mobile.md#blocks)).

## Today and now

`todayPlainDateAtom` and `nowZonedDateTimeAtom` refresh every 60 seconds and
on window focus or visibility (`use-today-tick.ts`, mounted in
`StateProvider`). Read them, not `Temporal.Now`, for anything that must
change at midnight or as time passes (overdue, the now line).

## Realtime

`use-realtime-sync.ts` is the shared SSE hook. The first connection needs no
catch-up. On the first event of each replacement stream the client refreshes
tasks, calendars and day data to cover missed changes. See
[the connection lifecycle](./services.md#sse-realtime-sync).

Such a refresh can land while a task is still being saved, and hold it as it
was before. So the task query drops an answer that lands during any write
with `TASK_WRITE_KEY`, and the last of those writes to finish reads the list
again. A new mutation that edits the cached task list has to do both, and to
edit it through `changeList`: when a write fails, the list goes back to what
it was before, and every later write in it is made again.

A new task shows, and can be changed, before the server has it, so a change
by ID waits for that task's create (`tasksMade`). A new mutation that
changes a task has to do that too.

## Undo

An update sent with `offersUndo: true` says what it did (`undoNotice` in the
app's `StateConfig`) and can be taken back, the latest first
(`undoLastAtom`). What to write back is worked out from the cached list
before and after the update, so a new action needs no code of its own. An
editor's Save has a notice only when it moved something to another day or time
(`isUndoQuiet`): one after every Save would be noise, and ⌘Z then says what it
took back.

- It writes only what the action changed, with the old `updatedAt` and
  `completedAt`, as ordinary updates in the same line.
- A task that no longer has what the action gave it is left alone: a late
  undo would overwrite what another device did since. For typed words the undo
  asks the server too (`tasks.get`), as the list of a window that's offline is
  old. Ticks and moves go by the list: 200 requests a minute is the limit, and
  many can be undone at once.
- The same action on several tasks is one step when each update has the same
  ID as its `offersUndo`. One that isn't saved leaves the step.
- A Done saved with other edits is two steps, the tick the first to go, as
  the notice names only that.
- Of "This and following" only a tick can be undone: the list doesn't show
  the rest until the server answers. With another repeat not even that, as the
  server makes the day again under a new ID.
- An added task or event is a step too, without a notice. Undo deletes it, a
  task with every day of its series, unless the list shows that something in it
  has changed or a subtask has come. What another device did in the last moments
  can be missed, as with Delete. An event with guests or a repeat stays, and
  undo says so: guests would be mailed again, and a day of the series can have
  been changed in a month that isn't loaded.
- A save or a delete that can't be taken back is a step without an `undo`
  (`lastingStep`): the first ⌘Z only says so, and the next goes further back.
- A deleted task comes back through `tasks.restore`, with its ID, times and
  subtasks: a create would stamp it anew. A day of a series stays deleted when
  the other days have changed since, other than ticked, as it could come back
  beside the day that took its place.
- A Google event dragged in the calendar goes through `saveEventDrag`, and an
  editor's Save of one through `saveEventEdits`. Undo puts back the changed
  fields and nothing else. There's none for a Save with a new repeat, video
  call or calendar, nor for one of an event with guests, who could be mailed
  again. A drag of such an event does have one: a drag can slip, and a wrong
  time in everyone's calendar is worse than a second mail.
- A deleted Google event comes back through `events.restore`
  (`deleteEventWithUndo`). Google keeps a deleted event, so it returns with
  its ID and meeting link; a new event with the same fields would have
  neither.

## Subtasks

A subtask is an ordinary task whose `parentTaskId` points at another task.
Checklist items are something else: Markdown lines at the start of the
notes (`checklist.ts`), with no dates or status of their own.

- **One level, never repeating, same user.** Recurrence would copy one
  parent's subtasks into every occurrence, so it is refused both ways.
- **Dates:** a subtask's start and due dates each fall within the parent's,
  inclusive, and an end the parent leaves unset doesn't bound. The rule is in
  `@kompose/api/routers/task/subtasks`, which the server and both apps
  import, so an editor can refuse what the server would.
- **A write never moves or completes subtasks unless it asks.** A parent's
  new dates that leave subtasks outside are refused unless the update sends
  `moveSubtasksInside: true`, and `completeOpenSubtasks: true` on an update
  that leaves the parent done finishes its open subtasks. The apps ask the
  user first, from the cached tasks. A subtask's status never changes its
  parent's.
- **Order:** `subtaskPosition`, then `createdAt`. A new subtask keeps the
  default 0 and `tasks.reorderSubtasks` writes positions below zero, so
  subtasks added after a reorder follow the reordered ones.

## Task presentation rules

`deriveTaskPresentation(task, ctx)` is the one
place that decides where a task shows: its Inbox membership, its section for
a date, and where search opens it. Date sections, tag sections and search
all read it.

- **Inbox:** unfinished, non-recurring tasks without a start date, including
  legacy rows with an orphaned start time. Inbox membership is independent
  of date sections: a past-due Inbox task also appears in today's Overdue.
- **Overdue:** unfinished tasks with a due date before today, or a scheduled
  end (`startDate` + `startTime` + duration, in the user's time zone)
  strictly before now. A due date of today is not overdue. Overdue takes
  precedence over Planned and Unplanned only in the date view for real
  today; past and future date views have no Overdue section.
- **Planned:** unfinished tasks with a start date matching the selected date
  and a start time.
- **Unplanned:** unfinished tasks with a matching start date and no start
  time.
  - Today also carries forward older non-recurring untimed tasks unless
    overdue. Recurring masters and occurrences do not carry forward.
  - Today's Unplanned also holds every unfinished task due today that no
    other Today section holds, whatever its start date, so a task due today
    is in Today exactly once.
- **Done:** completed tasks whose `completedAt` falls on the selected local
  date. A done task without one is in no date's Done. The server sets
  `completedAt` only when the status changes, so editing a done task keeps
  it on its day.
- **Tags:** Todo is every unfinished non-overdue task in the tag, whatever
  its date; Done is every completed one. Tag lists exclude recurring masters
  and occurrences.
- **Search destinations** don't depend on the selected date. Calendar wins
  for a task with both scheduling fields, then Inbox. Other overdue tasks
  open today's sidebar with an explicit date, before their own start date is
  considered. Remaining unfinished dated untimed tasks open their own date.
  Completed untimed tasks open their local completion date, the same date
  used by Done.
- **Order:** Inbox sorts by newest update. Date sections keep query order.
  Tags sort Overdue by the earliest due-date midnight or scheduled start,
  Todo by due date then start date (nulls last) then newest update, and
  Done by newest completion.

`bun test` in `packages/state` covers the 64 combinations of start date,
start time, due date and completion, each across past, today and future
selected dates, plus recurrence, overdue boundaries, DST and ordering. Add a
case there when a rule changes.
