# Mobile task editor

A task is created and edited in one sheet, a route of its own, opened from
the Tasks tab, the Calendar tab, or a link.

## Where to find it

- Routes: `apps/native/app/task/new.tsx` (`/task/new`) and
  `apps/native/app/task/[id].tsx` (`/task/<id>`). Both are registered in the
  root stack with the sheet options from `apps/native/lib/stack-options.ts`.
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

Top to bottom, each group a card (`FormSection`):

1. **Title.** An existing task has its done circle beside the
   title. A new task opens with the title focused.
2. **Schedule.** Start (a date chip, then a time chip once there is a date),
   Due, Duration, Repeat. A chip opens its picker inside the row: the iOS
   calendar for a date, wheels for a time or a duration. One picker is open at
   a time. Under an open date or time is a chip that removes the value. A
   start date can't be removed while the task repeats. Opening the calendar
   of a date that isn't set sets nothing: Today and Tomorrow sit above it,
   and one of them or a day in the calendar sets the date. Until then the
   calendar is drawn in grey (`unset` on `FormDatePicker`), because iOS
   always draws one day as chosen and in the app's dark accent today looked
   picked while the chip said None.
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
6. **Notes.** Last, so long notes don't push the rows above off the screen.
7. **Delete task**, for an existing task.

Numbers are steppers and choices are native menus, so a value that can't be
saved can't be entered.

## Closing and saving

- **✓** saves and closes at once. Writes are optimistic; a failed write rolls
  back and shows the app's error alert. It is off until the draft can save: a
  title or a link, and a start date when repeating.
- **✕** closes. With unsaved changes it asks "Discard changes?" first, and a
  swipe down doesn't close the sheet. With none, one swipe down closes it.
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
- Editing a repeating task's fields, tags or repeat asks for scope; Cancel
  keeps the edits.
- Deleting a repeating task asks for scope; deleting another asks to confirm.
- The done circle saves pending edits with the status.
- With changes, swipe down does nothing and ✕ asks; without, one swipe closes.
- Focusing Notes or the link field with the keyboard up keeps the field in
  view and doesn't move the title bar's content.
