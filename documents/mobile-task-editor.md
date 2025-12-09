# Mobile task editor

A task is created and edited on one page, a route of its own, pushed over
the tabs from the Tasks tab, the Calendar tab, or a link.

## Where to find it

- Routes: `apps/native/app/task/new.tsx` (`/task/new`) and
  `apps/native/app/task/[id].tsx` (`/task/<id>`). Both are registered in the
  root stack with `usePageScreenOptions` from `apps/native/lib/stack-options.ts`.
- Editor UI: `apps/native/components/tasks/task-editor.tsx`, with the repeat
  rows in `task-repeat-rows.tsx` and the links in `task-link-rows.tsx`.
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
| `/task/<id>` | That task. If the list hasn't loaded yet it waits; if the task is gone it says so. |

The same paths work as `kompose://` links. The Tasks tab's + makes a task
for the list on screen: no dates from Inbox, today as the start from Today,
tomorrow from Upcoming, and the tag from a tag's list. The calendar passes the slot that was tapped.

## Layout

The page uses the whole screen
([mobile.md](./mobile.md#app-structure--navigation) has the rules every
page follows). The bar holds back at the left and, at the right, ✓ and
before it a ••• menu with Delete task (an existing task only). Top to
bottom:

1. **Title**, the page's heading: 26pt, in the serif, written in place, with
   no card around it. An existing task has its done circle beside the
   title. A new task opens with the title focused, and reads it as it's
   typed (see "Typing a whole task").
2. **Schedule**, a card (`FormSection`), as is each group below. Start (a
   date chip, then a time chip once there is a date),
   Due, Duration, Repeat. A chip opens its picker inside the row: the app's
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
4. **Tags.** Every tag as a chip; tapping one turns it on or off. While the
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
5. **Links.** Rows that open the link, each with a remove button, and a field
   that adds a link when a web address is entered. The link appears at once;
   `tasks.parseLink` fills in its title when it answers. The first link fills
   an empty title and sets the duration when the link has one.
6. **Notes.** Last, in a card that takes the height the page has left
   (`FormNotes`), so a task with little set ends in room to write. On a
   page longer than the screen it is two lines tall until notes grow it.

A new section (a checklist, say) goes between the links and the notes.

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

- New task from the Tasks tab, and from an empty calendar slot with the
  slot's day and time filled in.
- "call mom tomorrow at 4 for 45m #health" fills the rows and saves as
  "Call mom"; a start date removed by hand stays removed.
- Each picker opens in its row and closes when another opens.
- Open Start on a task with no start date: no day is filled, the chip
  reads "None", there is no "Remove start date", and Back leaves without
  asking. Tap a day: the chip shows it and the Remove chip appears.
- "Add time" on a task that starts today gives the next half hour; on a
  task that starts another day, 9:00 AM. "Remove time" is one tap.
- Editing a repeating task's fields, tags or repeat asks for scope; Cancel
  keeps the edits.
- Deleting a repeating task asks for scope; deleting another asks to confirm.
- The done circle saves pending edits with the status.
- With changes, the swipe back does nothing and Back asks; without, the swipe
  leaves.
- Focusing Notes or the link field brings it above the keyboard, and the line
  being typed stays above it as notes grow.
- With the title focused, the tags ride on the keyboard and the form shows
  no Tags card; a tap turns one on and the keyboard stays up. The card
  comes back, with that tag on, when the keyboard goes.
