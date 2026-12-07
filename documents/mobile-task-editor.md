# Mobile task editor

A task is created and edited on one page, a route of its own, pushed over
the tabs from the Tasks tab, the Calendar tab, or a link. On the Tasks tab a
new task is typed into the composer instead (see "The composer"), which
opens the full New task page when asked.

## Where to find it

- Routes: `apps/native/app/task/new.tsx` (`/task/new`) and
  `apps/native/app/task/[id].tsx` (`/task/<id>`). Both are registered in the
  root stack with `usePageScreenOptions` from `apps/native/lib/stack-options.ts`.
- Editor UI: `apps/native/components/tasks/task-editor.tsx`, with the repeat
  rows in `task-repeat-rows.tsx`, the Alert row in `task-alert-row.tsx`, the
  links in `task-link-rows.tsx` and the checklist in `task-checklist.tsx`
  (its text format in `checklist.ts`).
- Composer: `apps/native/components/tasks/task-composer.tsx`, mounted by
  the Tasks screen. The card, its keyboard motion, the field, Add, the
  expand button and the chips are `apps/native/components/composer.tsx`,
  which the calendar's event composer is built from too
  ([mobile-event-editor.md](./mobile-event-editor.md#the-composer)).
- Draft and actions: `apps/native/hooks/use-task-editor.ts`.
- Form pieces shared with other editors: `apps/native/components/form/form.tsx`.
- Scope question for repeating tasks: `apps/native/lib/scope-alert.ts`.
- Shared recurrence logic: `packages/state/src/task-recurrence.ts` and
  `packages/state/src/recurrence-scope-options.ts`.

## Opening it

| Address | Opens |
| --- | --- |
| `/task/new` | A new inbox task: no start, no due date. |
| `/task/new?startDate=2026-12-02&startTime=09:00&dueDate=2026-12-03` | A new task with those fields filled in. Each is optional; `startTime` needs `startDate`. |
| `/task/new?title=call%20mom%20at%204&without=start` | A new task with that text in its title, read as if it had been typed. `without` lists what the reading leaves as words of the title, joined with commas: `start`, `due`, `duration`, `link`, `note`, or a tag's ID. The composer's expand button passes both. |
| `/task/<id>` | That task. If the list hasn't loaded yet it waits; if the task is gone it says so. |

The same paths work as `kompose://` links. The calendar passes the slot that
was tapped. The Tasks tab's + opens the composer, not this page.

## The composer

The Tasks header's + opens a card on top of the keyboard, over the list,
which stays visible under a light dimming. It is `TaskComposer`, and it is
the main way to add a task.

- **One field, read as it's typed** by the same model as the full page (see
  "Typing a whole task"). The field grows to three lines, then scrolls.
- **What was read shows as chips** under the field, after "Saves as …":
  the day and time, the repeat, the length, the due date, links, a note,
  and tags. With nothing read there are no chips and no empty row.
- **A tap on a chip takes it off**, and its words stay in the title:
  "Book club tomorrow" with the day taken off saves as "Book club
  tomorrow", with no date. `readingWithout`
  (`components/tasks/reading-without.ts`) does it, by reading those words
  as title again. A repeat goes with its start, because it counts from it.
- **A new task belongs to the list on screen**: no dates from Inbox, today
  as the start from Today, tomorrow from Upcoming, and the tag from a tag's
  list (`newTaskForList` in `components/tasks/new-task-link.ts`). These
  show as chips too and come off the same way.
- **Add, or Return, saves** and leaves the composer and the keyboard up
  with the field empty, for the next task. The save is optimistic, with the
  app's error alert if it fails; the phone taps lightly, and VoiceOver says
  what was added. The new row appears in the list behind with the list's
  own animation, when the list on screen is where it belongs.
- **A task that went to another list says so**, where the chips were: a
  check mark and "Upcoming · Tomorrow 1:00 PM", read as "Added to …"
  (`addedNotice` in
  `components/tasks/added-notice.ts`), with **Undo** at the line's end. On
  Inbox, "Call dentist tomorrow 3pm" cleared the field and nothing showed
  in the list behind, because the task is in Upcoming. A tap on the line
  puts that list on screen behind the composer, which stays open. Undo
  deletes the task and puts its text, and the chips that were taken off,
  back in the field. The line goes after 5 seconds, at the next key press,
  or when the composer closes. On one line Undo keeps its width and the
  place is cut short when both don't fit. A task that is in the list on
  screen has no line: its row is the answer. No toast: the composer is
  where the eyes are, and the tab bar's own notice is under the keyboard.
- **The expand button** opens the full New task page with the same draft:
  the text, the list's start and tag, and the chips taken off. The composer
  empties, since the page has the draft now, and its card is hidden by
  React state in the same render: Reanimated's values don't reach a screen
  while another is pushed over it, and the emptied card stayed up as the
  page slid in. The page opens with the keyboard down, for the fields under
  the title. It doesn't focus its title again: taking the keyboard back
  while the composer's was still leaving left the page scrolled, its title
  under the header's buttons.
- **Closing**: a tap on the list behind, a swipe down on the card, or
  putting the keyboard away. The composer is open exactly as long as its
  field has the keyboard, so there is one rule for all three. Text that
  wasn't added stays for the next open, in memory only.
- **VoiceOver**: the card is a modal region, the two-finger scrub closes
  it, and each chip says what a tap does.

How it opens fast:

- It is mounted with the Tasks screen, off the screen, so opening builds
  nothing. The model loads with the first open, not with the screen.
- The card is shown by a shared value, in the frame after the touch, and
  the field takes focus a frame after the card is drawn whole. iOS holds
  the app's main thread while it sets a keyboard up, 150 to 650 ms for the
  first keyboard of a launch, so a focus that came before the card's first
  drawn frame left the screen without a card until that was done. Two
  frames after the touch, counted on the JS thread, was sometimes before
  it: about one open in ten showed nothing for 0.9 s.
- The card doesn't ride the keyboard up. It goes straight to where the
  keyboard will stop (the last keyboard's height, from `keyboardWillShow`)
  and the keyboard rises under it. A card that followed the keyboard, with
  Reanimated's `useAnimatedKeyboard` or with a spring started from the
  keyboard's events, sat under the keyboard for the first frames of every
  open, because nothing in the app can move while the keyboard is set up.
  The first open of a launch has no height yet, so the card goes to about
  an iPhone keyboard's (342pt) and the keyboard's own height corrects it by
  a point or two as it rises. With no height, the card waited on the tab
  bar for the first keyboard to be set up (a third of a second) and then
  jumped to it: two motions. The height is shared by both composers, so
  the Calendar's opens in place after the Tasks keyboard and the other way
  round. Closing, the card does follow the keyboard down.
- Never give the card or its parents `pointerEvents="none"`: iOS won't
  give the keyboard to a field inside a view that takes no touches, and
  the composer closed as it opened.

## Layout

The page uses the whole screen
([mobile.md](./mobile.md#app-structure--navigation) has the rules every
page follows). The bar holds back at the left and, at the right, ✓ and
before it a ••• menu with Delete task (an existing task only). Top to
bottom:

1. **Title**, the page's heading: 26pt, in the serif, written in place, with
   no card around it. An existing task has its done circle beside the
   title. A new task opens with the title focused, unless the composer
   handed its title over, and reads it as it's typed (see "Typing a whole
   task").
2. **Schedule**, a card (`FormSection`), as is each group below. Start (a
   date chip, then a time chip once there is a date),
   Due, Duration, Repeat, Alert. A chip opens its picker inside the row: the app's
   month of days for a date (`DayPicker`, see
   [mobile.md](./mobile.md#picking-a-day)), iOS wheels for a time or a
   duration. One picker is open at a time.
   - **A date with nothing set opens with no day chosen**: this month, today
     ringed, the chip still "None". Looking changes nothing, so Back leaves
     without asking. A tapped day sets the date. It was set to today as
     the calendar opened while the calendar was SwiftUI's, which always
     draws some day as chosen.
   - **"Add time" sets a time as it opens the wheels**, which can't show a
     time that isn't chosen: the next half hour when the task starts
     today (11:30 PM at the latest), and 9:00 AM on any other day, where
     the time it is now says nothing about when (`defaultStartTime` in
     `components/tasks/schedule-days.ts`).
   - Under an open date or time that is set is a chip that removes it
     ("Remove start date", "Remove due date", "Remove time"); a date that
     isn't set has none. A start date can't be removed while the task
     repeats.
3. **Repeat rows**, shown once Repeat isn't "Never": Every (a stepper),
   the weekdays for a weekly repeat, the day for a monthly one, and Ends
   (never, on a date, or after a number of times). Choosing a repeat for a
   task with no start date sets the start to today. A repeat can't end before
   the task starts; moving the start past the end moves the end too.
4. **Alert**, the last row of the schedule, on a task with a start time
   only: a day with no time has nothing to alert at, so the row comes with
   "Add time" and goes with "Remove time". It is the event page's control
   and words: a native menu of "Default (at start time)", None, At start
   time, 5, 10, 15 and 30 minutes before, and 1 hour before.
   - **Default** is the lead time in Settings → Notifications on the phone
     in hand, and says what that is. On a phone that doesn't remind of
     tasks (the switch is off, or iOS doesn't allow notifications) it reads
     "Default (off)".
   - **Any other choice is the task's own** and is saved with the task
     (`task.alert`), so every phone reminds the same way. See "Reminders"
     in [mobile.md](./mobile.md#reminders) for how it is stored.
   - **Whether this phone alerts at all is still its switch in Settings.**
     When the task has an alert of its own and this phone won't give it, a
     line under the card says so and where to turn reminders on.
   - On a repeating task the choice asks for the scope like any other
     field: this occurrence, or this and the following ones.
5. **Checklist.** A row for each item, with a circle that ticks it, its
   text to edit and a handle to drag it by, then an "Add item" row. See "Checklist" below.
6. **Tags.** Every tag as a chip; tapping one turns it on or off. While the
   title has the keyboard, the chips sit in one scrolling row on top of the
   keyboard instead (`KeyboardRow` in `task-editor.tsx`) and the form has
   no Tags card, so the tags show once. The row moves with the keyboard
   frame by frame (Reanimated's `useAnimatedKeyboard`), a drag that pulls
   the keyboard down included, and fades out when the title loses the
   keyboard, as the card comes back. It is solid, and so is the page
   behind the keyboard under it: the keyboard is translucent, and the form
   showed through. React Native's `InputAccessoryView` was tried first, when
   the editor was a modal screen: opened with its field focused it never
   showed, and the field couldn't be focused again. It hasn't been tried
   on the page.
7. **Links.** Rows that open the link, each with a remove button, and a field
   that adds a link when a web address is entered. The link appears at once;
   `tasks.parseLink` fills in its title when it answers. The first link fills
   an empty title and sets the duration when the link has one.
8. **Notes.** Last, in a card that takes the height the page has left
   (`FormNotes`), so a task with little set ends in room to write. On a
   page longer than the screen it is two lines tall until notes grow it. The field shows the notes
   without the checklist's lines.

A new section goes between the links and the notes.

Numbers are steppers and choices are native menus, so a value that can't be
saved can't be entered.

## Typing a whole task

A new task's title is read by the same model as the web's command bar
([mobile.md](./mobile.md#task-parser)), on every change: "call mom tomorrow
at 4 for 45m #health" sets the start to tomorrow at 4:00 PM, the duration to
45 minutes and the Health tag, and the task saves as "Call mom".

- **The form shows the reading as it changes.** The rows below are the
  preview; there is no separate one.
- **The title field keeps what was typed**, so the text never moves under
  the cursor. A line under it, "Saves as …", gives the title that will be
  saved when it differs, and the tags that were read, because a tag that
  was read can be off the end of the row of tags on the keyboard.
- **A field set by hand stays.** `useTaskEditor` keeps only the user's own
  changes (`TaskEdits`) and lays them over the reading, which is laid over
  what the page opened with. Removing a start date the model read keeps it
  removed.
- **Links typed in the title** become link rows. Their titles are looked up
  once the text has been still for half a second; a title that is only a
  link saves as the link's title.
- **✓ before the model has loaded** waits for the reading, then saves. The
  page has already closed.
- **Editing an existing task reads nothing** and doesn't load the model
  (`TaskEditor` and `NewTaskEditor` in `task-editor.tsx`).

## Checklist

A task can hold a list of smaller things to tick off. There is no table or
column for it: the items are the Markdown task items the task's notes
(`description`) start with, which the web app shows as they are.

```
- [x] Renew passport
- [ ] Book flights

Budget is in the shared sheet.
```

- **`checklist.ts`** reads and writes that text. `readChecklist` gives the
  items (the task-item lines the text starts with) and the notes
  (everything under them); `writeChecklist` puts the items first, a line
  each, then a blank line, then the notes. A line counts as an item when it
  starts with `- [ ] ` or `- [x] ` (also `*`, `X`, and leading spaces) and
  has text. Items and notes read back exactly as they were written, which
  is what lets a field edit them letter by letter.
- **A task item under other notes is notes.** Only the lines the text
  starts with are the checklist, so no line ever moves: "- [ ] Pack" typed
  in the Notes field stays in Notes while it is typed, and a list written
  on the web under a line of text shows on the phone as text. Notes that
  start with a task item when there is no checklist are written under a
  blank line while the page is open, to stay notes while they are typed;
  saving trims it, so they are the checklist the next time the task opens.
- **The card** (`task-checklist.tsx`) is under the schedule, so a task's
  items show when its page opens. Its heading counts them ("Checklist ·
  2/5"). A task with no items has the "Add checklist item" row alone, with
  no heading.
- **Adding.** Type in the "Add item" row and press Return: the item joins
  the list and the row is empty for the next one, with the keyboard still
  up. Return on the empty row puts the keyboard away. What is typed there
  is already part of the notes text, so ✓ saves it without Return.
- **Ticking** an item strikes it through, with a light haptic tap. It stays
  where it is. On a saved task the tick is saved at once, on this occurrence
  of a repeating task (`arrangeChecklist`): ticking is doing the task, not
  editing it, so Back leaves without asking. A tick over notes or items that
  aren't saved yet waits for ✓ with them, as does one on a new task.
- **Reordering.** Drag an item by the handle at its trailing edge (three
  lines, 44 points wide). The handle picks the row up as soon as the finger
  moves up or down, with no hold, since nothing else starts there. The row
  lifts, the others part and the page scrolls near its edges exactly as a
  task does in its list: it is the same code (`components/reorder/`, see
  "Reordering by dragging" in [mobile.md](./mobile.md#tasks-implementation)).
  The move reorders the items' lines in the notes text, each with its tick.
  Like a tick, it is saved at once on a saved task (`arrangeChecklist`),
  and waits for ✓ over unsaved notes or items and on a new task. The rows
  slide only during a drag: an item that grows a line while it is typed
  moves the rest of the page at once, as before. VoiceOver reads the handle
  as "Reorder <item>", with the actions "Move up" and "Move down".
- **Removing.** Clear an item's text: the item is gone from what ✓ saves at
  once, and its row goes when the field is left. There is no swipe.
- **In a list,** a task with a checklist shows its progress among its
  details ("2/5", `checklistProgress`).
- The card keeps its rows in its own state so that a row whose text has
  been cleared can stay while its field has the keyboard, and so that each
  row keeps its key while rows above it come and go. It takes the rows from
  the notes text again whenever that text holds other items than the card
  wrote (the task changed on another device).
- Not built: an item of several lines (pasted line breaks become spaces),
  a swipe to delete, and showing the checklist
  on the web as anything but text.

## Closing and saving

- **✓** saves and closes at once. Writes are optimistic; a failed write rolls
  back and shows the app's error alert. It is off until the draft can save (a
  title or a link, and a start date when repeating) and, for an existing
  task, until something has changed.
- **Back** leaves. With unsaved changes it asks "Discard changes?" first, and
  the swipe back is off. With none, the swipe leaves too, and so does a new
  task with nothing typed. Back is iOS's own button until there is something
  to lose, and only then the page's own (they look the same): iOS starts the
  slide back at the touch, where a button handled in JavaScript started it
  two or three frames later.
- **••• → Delete task** asks first (see "Repeating tasks").
- **The done circle** marks the task done (or not done) and closes. Unsaved
  edits save with it, so they're never dropped.
- A blank title falls back to the first link's title or host.

## Repeating tasks

`getTaskUpdateScopeDecision` decides whether a save needs a scope:

- Changes to a repeating task's fields or tags ask "Only this occurrence" or
  "This and following".
- A change to the repeat itself asks too.
- A task that doesn't repeat saves at once.

Deleting a repeating task asks the same question. Deleting any other task
asks for confirmation, since there's no undo. The questions are native
alerts (`askScope`); Cancel goes back to the editor with the edits kept.
Dropping a repeating task at a new time on the calendar asks through the same
function.

## Quick QA checklist

- New task from an empty calendar slot, with the slot's day and time filled
  in.
- The Tasks tab's + shows the composer on the keyboard. "Call mom tomorrow
  3pm 30m #health" shows three chips; Return adds it and the composer
  stays for the next one. A chip tapped off puts its words back in "Saves
  as …". Expand opens the full page with the same text and chips.
- The composer closes on a tap behind it, a swipe down, and when the
  keyboard goes; the text is still there on the next open.
- "call mom tomorrow at 4 for 45m #health" fills the rows and saves as
  "Call mom"; a start date removed by hand stays removed.
- Each picker opens in its row and closes when another opens.
- Open Start on a task with no start date: no day is filled, the chip
  reads "None", there is no "Remove start date", and Back leaves without
  asking. Tap a day: the chip shows it and the Remove chip appears.
- "Add time" on a task that starts today gives the next half hour; on a
  task that starts another day, 9:00 AM. "Remove time" is one tap.
- A task with a start time has an Alert row under Repeat; "Remove time"
  takes it away. Choose "5 minutes before", ✓, and open the task again: the
  row shows it, and the reminder comes five minutes before the start.
- Editing a repeating task's fields, alert, tags or repeat asks for scope;
  Cancel keeps the edits.
- Deleting a repeating task asks for scope; deleting another asks to confirm.
- The done circle saves pending edits with the status.
- With changes, the swipe back does nothing and Back asks; without, the swipe
  leaves.
- Focusing Notes or the link field brings it above the keyboard, and the line
  being typed stays above it as notes grow.
- With the title focused, the tags ride on the keyboard and the form shows
  no Tags card; a tap turns one on and the keyboard stays up. The card
  comes back, with that tag on, when the keyboard goes.
- Add two checklist items with Return between them, tick one, clear the
  other and tap ✓ at once: the notes text has the ticked item only, above
  the notes. Opening a task with a checklist and closing it asks nothing.
- Open a saved task with a checklist, tick an item and go back: nothing is
  asked, and the list shows the new count.
