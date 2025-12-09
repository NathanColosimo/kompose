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

The same paths work as `kompose://` links. The Tasks tab's + passes today
as the start and tomorrow as the due date; the calendar passes the slot
that was tapped.

## Layout

The page uses the whole screen
([mobile.md](./mobile.md#app-structure--navigation) has the rules every
page follows). The bar holds back at the left and, at the right, ✓ and
before it a ••• menu with Delete task (an existing task only). Top to
bottom:

1. **Title**, the page's heading: 26pt, in the serif, written in place, with
   no card around it. An existing task has its done circle beside the
   title. A new task opens with the title focused.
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
4. **Tags.** Every tag as a chip; tapping one turns it on or off.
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
