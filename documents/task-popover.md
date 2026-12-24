# Task Editor (web)

The inline task editor, opened from a sidebar row or a calendar task block,
and the task side of the calendar's create popover. It is
`apps/web/src/components/task-form/task-edit-popover.tsx`.

- `TaskEditPopover` always has a task. The only tasks it creates are that
  task's subtasks, typed on a line under them; any other create goes through
  the create popover.
- Words left on that line, or in the checklist's, go with Save and with **Mark
  done**, the checkbox beside the title.
- `TaskCreateForm` runs in the sidebar dialog. In the Task tab of
  `EventCreationPopover` it has no
  buttons of its own: the create popover's Add calls it through
  `submitRef`, and the two tabs swap title, description, date, time and
  duration through `createInteropRef`. See
  [event-popover.md](./event-popover.md).
- A phone's **+** opens it as one line with its reading as chips, as the
  iPhone app does. It's the same form shown short, so **Details** keeps the
  words and the chips taken off. Adding from the line keeps it open for the
  next task.
- `TaskFields` is what both forms share.

## Fields

- Clearing the start date also clears the time.
- Repeat end dates before the start are disabled.
- The first link's metadata fills an empty title and the duration
  ([link-parsing.md](./link-parsing.md)).

## Saving

- Save, Mark done and task creation close the editor at once. The shared
  task mutations are optimistic; a failure rolls back, and a notice keeps
  what was typed until **Try again** or **Discard**.
- Escape and a click outside ask before dropping unsaved edits; Cancel
  doesn't ([event-popover.md](./event-popover.md#saving-edit-mode)).
- Repeated submits commit once per editor opening, or once per text on the
  phone's one line. The New task dialog with all its fields also closes on
  submit, so an old save can't reset a reopened draft.
- Mark done includes unsaved edits in the same write, after choosing scope
  when needed.
- Save writes only the fields edited in it, and nothing when none was. A
  change from elsewhere (another device, the assistant) that hasn't arrived
  yet stays, and so do the notes of a series' other days when only its tags
  change. One that arrives while the editor is open shows in each field not
  edited here; an edited field keeps the edit. Notes and checklist are one
  field.
- The editor is part of its row or block and is lost with it. While it is
  open, the lists keep the row where it was (`keepRowsAtom`) and the hours
  grid keeps its layout (`GridEditContext`). A new place that shows tasks
  needs the same. This holds for a task deleted elsewhere too, so the words
  typed can be saved as a new task.

## Repeating tasks

- Editing an occurrence of a series asks **Only this occurrence** or **This
  and following** when the edit could apply beyond it. The question and its
  default come from `getTaskUpdateScopeDecision` in
  `packages/state/src/task-recurrence.ts`, shared with iOS.
- **Mark done** with unsaved edits on a series follows the same rules, then
  saves the edits and the status in one write; the status applies to this
  occurrence only.
- **Delete** on a recurring task offers this occurrence or this and
  following; otherwise it asks to confirm.

## Keyboard and focus

- The editor takes focus when it opens, so Tab reaches its fields. Focus
  goes to the editor itself, not the title, so Backspace still deletes the
  task.
- **Cmd+Enter** saves. **Backspace** or **Delete** (outside a text field)
  asks to delete. Neither works while a question is open over the editor.
- When the delete question closes, focus returns to the editor if Backspace
  opened it, or to the trash icon if the icon did.
- Opened from command-bar search or the desktop app, the editor scrolls its
  task into view as it opens, and follows it
  ([command-bar.md](./command-bar.md)).
- The app-wide shortcuts are in [hotkeys.md](./hotkeys.md).

## Phone widths

- In the phone layout (the `phone` variant in `apps/web/src/index.css`) every
  popover is a sheet from the bottom. It is the same element, restyled by
  `.phone-sheet`, not a second component: turning the phone or narrowing the
  window swaps the layout under an open editor, and a remount would lose what
  was typed. A dialog that should be one needs that class and a `SheetHandle`
  inside, or a finger can't pull it down.
- Only a new task or event may focus a field as it opens. A field focused within
  the tap brings up the iPhone's keyboard, which would cover an item someone
  only wanted to read.
- The task list and the calendar are two pages of the bottom bar. The list
  lies over the calendar, which stays laid out and inert, so both keep their
  scroll place and an open editor keeps its anchor. The calendar comes back when
  the command bar or the **c** key creates an event, and when search or the
  desktop app opens a task on it. Back from Settings shows the page you left.
- Which page shows doesn't change the panel choice saved for wide windows
  (`apps/web/src/state/sidebar.ts`).
