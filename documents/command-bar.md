# Command Bar

One field over tasks, events and what to add (`Cmd+K`, or `Ctrl+K` off the
Mac), the same in the dashboard's dialog and in the desktop popup.

## The list

- **Order.** First, up to four tasks and coming events with every typed word
  at the start of a word of their title. Then New task, what wasn't saved and
  New event. Then the other tasks, coming events, done tasks and past events.
  So Enter opens what was meant, and adds a task when nothing is called that.
  With nothing typed, or "new event" or "create event", New event is first.
- **The first rows come only from what is loaded:** the tasks and the next
  14 days' events. The event search answers later, and a row that lands
  above the selected one would change what Enter is about to do.
- With nothing typed, the tasks added since the bar opened are first, so
  Enter opens the last one.
- **A repeating task or event is listed once,** on its next day, or its days
  would fill the list.
- **It keeps one height,** so no row moves while you type.
- The text stays when the bar is closed without a pick, selected the next
  time it opens.
- New event opens its form without the typed words, as the form can't be
  given a title yet. They stay in the field.
- cmdk quirk: on a typed letter it selects the first row, but scrolls to the
  row that was selected before, so the list is scrolled to its top by hand.
  A screen reader is still told of that earlier row until an arrow key.

## Where a pick opens

- A task resolves one destination before anything opens
  (`deriveTaskPresentation`; the rules are in
  [state.md](./state.md#task-presentation-rules)). A task on the calendar
  opens on its day there; any other switches the left sidebar to its list
  and opens in it.
- An event opens on its day in the hours. Its editor is held by the event's
  time in that day, not by its block: that can be behind "+3", or not loaded
  yet.
- The editor scrolls its task or time into view as it opens.

### Narrow windows

Below 768px an open task list fills the view and the calendar behind it is
inert (see [task-popover.md](./task-popover.md#phone-widths)). New event, the
**c** key, and opening a task or an event on the calendar fold the list
first, so their popovers anchor on screen. Opening an Inbox or Today task
opens that list.

## Event search

The phone's (`packages/state/src/event-search.ts` and
`hooks/use-event-search.ts`): the titles, places and notes of the visible
calendars' events, from 12 months before this month to 12 after
(`googleCal.events.list` with `query`), after a 500 ms pause. A calendar
whose search fails is reported under the results; the other calendars'
events still show.

## Create Task

Type the task as you'd say it: "call mom tomorrow at 4 for 30m #family",
"pay rent every month on the 1st", "standup notes https://… due fri".
A small model (`packages/task-parser`) reads the title, description, start
and due dates, time, duration, repeat, links and tags, and a preview of the
fields updates as you type. Typing `#` suggests your tags.

Words that matter stay in the task: names, account or ticket numbers,
conditions like "on the way home", a named event a deadline hangs on
("before the fitting"), what ends the line ("after lunch", "asap"), and a
"#tag" or "@tag" that doesn't exist. So does the hour of a deadline ("send it
by friday 5pm" is "send it by 5pm"), as a due date is only a day. The parser
reads English date and time phrases, including day.month dates ("on 12.03").
How the model was trained and evaluated is in
`packages/task-parser/training/README.md`.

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
- The desktop popup has no toasts, so there the "Not saved" list in Create task
  says that a save was refused. Elsewhere the toast does, with "Try again": both
  at once could add the task twice.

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

The model returns the input's URLs as `links: string[]`. The command bar looks up metadata once the list of URLs stops changing, even if you keep typing. You can create the task before the lookup finishes. Links still waiting for metadata are saved with `provider: "unknown"`. Only the first link can supply the title and duration.

## Keyboard Navigation

| Key | Action |
| --- | ------ |
| `↑/↓` | Move through the rows |
| `↵` | Open or add the row |
| `Tab` | Complete a tag |
| `Esc` | Close |

## Desktop Global Shortcut (Electron)

- The desktop app has a dedicated `command-bar` popup window, separate from
  the dashboard window. It renders the same `CommandBarContent` as the web
  dialog.
- **A pick in the popup opens in the dashboard's window,** which gets the
  same `CommandBarPick` as the in-page bar. Electron passes it on without
  reading it, so a new kind of pick needs no desktop release. It has to stay
  an object: Electron takes a string for a calendar day.
- Electron creates the popup hidden once the main window has loaded, and keeps
  it loaded until the main window loads again. Otherwise the popup would keep
  running an old release that may not understand the new API. A global shortcut
  toggles it, and a click outside hides it.
- On macOS, dismissal gives focus back to the app that had it before,
  without showing the main Kompose window.
- The popup's window takes the height of what it shows (the list, or the
  sign-in note) with a `ResizeObserver`, up to 520px.
- On the web, the command bar's content ships with the dashboard (about
  6 KB gzipped). Loaded on first open instead, it left the first ⌘K a
  dimmed page without controls for about 300 ms.
