# Command Bar

Unified command palette (`Cmd+K`) for quick actions in Kompose.

## Actions

| Action | Description |
| ------ | ----------- |
| Search tasks | Search titles, notes, checklist items and tags. Select one to go to it and open its editor. |
| Search events | Search the visible calendars' events. Select one to open its editor. |
| Create task | Quick task creation from free text, read by an on-device model |
| Create event | Opens the calendar's create popover, like the **c** key (shown as its shortcut); see [hotkeys.md](./hotkeys.md) for where it starts. In the in-page bar only: the desktop popup is a separate window from the calendar. |

Picking Search tasks or Create task with the mouse keeps typing in the
search field, so the page's shortcuts (such as **c**) don't take the keys.

Closed with nothing picked, by Esc or a click elsewhere, the bar opens with
the same text for the next ten minutes, selected so that typing replaces it.
After a pick or an added task it opens empty.

## Typing on the First Page

- **The bar is first of all for adding things.** Above the row that creates
  a task go only the actions and what has the text in its title: open tasks
  and the coming two weeks' events. A match in notes, a place or a tag goes
  below it, so "insurance" and Enter makes a task when some event's notes
  mention insurance. Done tasks go below too: typing one again is for making
  it again.
- **Nothing that loads while you type goes above that row,** so what Enter
  does never depends on the server. The coming events are the calendar's own
  queries, one per month, and near the end of a month the calendar may not
  have the next one yet.
- The server is asked once, for the text's first three letters: a longer
  text can only find events those letters found, so the device does the
  rest. Asking after each pause, as Search events does, sends one request
  per calendar each time, and adding a few tasks in a row could reach the
  limit of 200 a minute and fail. It isn't asked again after a failure
  either.
- A repeating event is listed once, at its next time. Search events lists
  every time.

## Search Tasks Behavior

- An empty search shows open tasks. Typing also finds completed tasks. A repeating task is listed once, at its next open time, so it cannot fill the results.
- Each result shows where it opens: the calendar (with its date), Today (or
  Tomorrow, Yesterday, a date), or Inbox.
- Selecting a task resolves one destination before opening anything
  (`deriveTaskPresentation`; the rules are in
  [state.md](./state.md#task-presentation-rules)). A task on the calendar
  navigates to its date and opens only the calendar popover; any other
  switches the left sidebar to its list and opens only the sidebar popover.
- The editor scrolls its task into view as it opens and follows it, so a
  task outside the calendar's visible hours or scrolled out of the list
  still gets an editor on screen.

### Narrow windows

Below 768px an open task list fills the view and the calendar behind it is
inert (see [task-popover.md](./task-popover.md#phone-widths)). "Create
event", the **c** key, and opening a task or an event on the calendar (from
search or the desktop popup) fold the list first, so their popovers anchor
on screen. Opening an Inbox or Today task opens that list.

## Search Events Behavior

The phone's event search (`packages/state/src/event-search.ts` and
`hooks/use-event-search.ts`):

- With nothing typed it lists the next 14 days from real today, whatever
  the calendar shows, including what is under way. Those months are the
  grid's own queries.
- Typing searches the titles, places and notes of the visible calendars'
  events from 12 months before this month to 12 after
  (`googleCal.events.list` with `query`), after a 250 ms pause. Matches
  are grouped by the day they start, coming days first, then the past ones
  under Earlier, latest first.
- A calendar whose search fails is reported above the results; the other
  calendars' events still show.
- **In the in-page bar the editor opens beside the selected row, over the
  results**, not on the grid: the event may be outside the days shown, in
  an all-day overflow, or a repeating occurrence elsewhere. The editor is
  rendered from the row, so its keys are stopped before the list's (which
  would move the selection or pick a row). Closing it gives the search
  field its focus back.
- **The desktop popup has no editor to open,** so it asks the main window
  for the event as it does for a task: the calendar goes to the day it
  starts and opens its editor there. The bridge calls the event's key
  `taskId`, so installed apps pass it on. The request waits until the day's
  events have loaded.
- The popup keeps the coming two weeks loaded while it's hidden, and asks for
  them again as it opens if they're over a minute old. It takes over the main
  window's choice of calendars when that changes: an event of a hidden
  calendar has no block there to open.

## Create Task

Type the task as you'd say it: "call mom tomorrow at 4 for 30m #family",
"pay rent every month on the 1st", "standup notes https://… due fri".
A small model (`packages/task-parser`) reads the title, description, start
and due dates, time, duration, repeat, links and tags, and a preview of the
fields updates as you type. Typing `#` suggests your tags. A tag nobody typed
is a guess (`confidence` below 1) and can be taken off its chip. It then stays
off until the text is emptied or typed over; typed as `#tag` it counts again.

Words that matter stay in the task: names, account or ticket numbers,
conditions like "on the way home", and a named event a deadline hangs on
("before the fitting"). The parser reads English date and time phrases,
including day.month dates ("on 12.03"). How the model was trained and evaluated
is in `packages/task-parser/training/README.md`.

A number alone straight after the title's words stays in the title: "Buy
stamps 3" is not at 3 PM and "Order 30" is not 30 minutes long. A number is
a time or a length with a cue before it ("at 3", "for 30"), with its own
marker ("3pm", "3:00", "30m", "1530"), or beside something else that says
when ("tomorrow 3", "9 15m"). The model labels such a number as a time now
and then, so the rule is applied to its labels (`isTitleNumber` in
`packages/task-parser/src/fields.ts`).

- The desktop popup starts loading the model on mount
  (`usePreloadTaskParser`), so it's ready by the time the command bar opens.
  The dashboard waits until its tasks and tags have loaded and no other query
  is fetching (`usePreloadTaskParserAfterData`), so the first download doesn't
  compete with the dashboard's data. Opening the command bar sooner loads it
  right away.
  The weights (14 MB, Git LFS) are kept in the Cache API between sessions.
- Parsing runs in a SharedWorker (`packages/task-parser/src/worker.ts`). The
  worker loads the weights when a window connects and posts `null` once ready,
  or the error. Each parse sends its own reply port; Temporal values cross the
  boundary as ISO strings, and `worker-client.ts` turns them back into
  Temporal objects. Every window and tab of a deploy shares one worker and one
  loaded model. If the worker's script can't load, its `error` event fails the
  load, and the command bar creates plain tasks.
- Enter clears the submitted input immediately and creates the task optimistically. If the model has no parse yet, creation waits for it. Clearing the input blocks a second submit; save completion never clears newer typing.

### On the phone

The iPhone app runs the same parser for its quick-add, with the model's
math in a native module; see [mobile.md](./mobile.md#task-parser). The
platform-neutral half of the hook (the queries, `MagicParse`, `resolve`) is
`useMagicParse` in `packages/state/src/hooks/use-magic-task.ts`; each
platform passes it the query that loads its model.

### On the iPad

`⌘K` opens the bar over the workspace
(`apps/native/components/workspace/command-bar.tsx`). A task found opens as
its page in the inspector. Create task opens the sidebar's composer, the
quick-add above, instead of a second one inside the bar.

### URL detection

The model returns the input's URLs as `links: string[]`. On task creation, `tasks.parseLink` is called for each URL to build the `links: LinkMeta[]` array. Auto-fill (title, duration) uses the first link's metadata only. Each link is displayed as a separate badge showing its provider name.

## Keyboard Navigation

| Key | Action |
| --- | ------ |
| `↑/↓` | Navigate through items |
| `↵` | Select item / create task |
| `Esc` | Go back to root view, or close |

## Desktop Global Shortcut (Electron)

- The desktop app has a dedicated `command-bar` popup window, separate from
  the dashboard window. It renders the same `CommandBarContent` as the web
  dialog.
- **Selecting a task or an event in the popup doesn't open it there.** The
  popup emits the same typed open request as the in-page bar does for a task
  and focuses the dashboard window, which routes to the calendar or the
  sidebar and opens the matching popover.
- Electron creates the popup hidden at startup and keeps it loaded. A global
  shortcut toggles it, and a click outside hides it.
- Esc from Search or Create returns to the root list; Esc from the root
  dismisses the popup. On macOS, dismissal gives focus back to the app that
  had it before, without showing the main Kompose window.
- The popup sizes itself to the dialog's content with a `ResizeObserver`,
  up to 520px tall.
- Shortcut presets in Settings: `CommandOrControl+Shift+K` (default),
  `Control+Space` and `Alt+Space`. Electron's `globalShortcut` registers
  them and `conf` saves the choice. A failed registration keeps the old
  shortcut.
- On the web, the command bar's content ships with the dashboard (about
  6 KB gzipped). Loaded on first open instead, it left the first ⌘K a
  dimmed page without controls for about 300 ms.
