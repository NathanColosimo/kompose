# Task Editor (web)

The inline task editor, opened from a sidebar row or a calendar task block,
and the task side of the calendar's create popover. It is
`apps/web/src/components/task-form/task-edit-popover.tsx`.

- `TaskEditPopover` always has a task. The only tasks it creates are
  subtasks of it, from a checklist item or what's typed in "Add step".
- `TaskCreateForm` runs in the sidebar dialog and in the Task tab of
  `EventCreationPopover`, where the two tabs swap title, description, date,
  time and duration through `createInteropRef`. See
  [event-popover.md](./event-popover.md).
- `TaskFields` is what both forms share.

## Nothing moves under the pointer

- What's done is folded by how it was when the editor opened. A step ticked
  now, or a block marked as worked, stays in its place until the next opening.
- An editor is held by where its row was, not by the row, which can move
  when one of its subtasks is ticked. Near the window's bottom the popover
  library would also move it up or down as its height changes: `EditorFold`
  and `holdTop` keep its top where it is.
- Nothing is added or removed as a field loses focus, except a typed link,
  whose line is as high as its field. A press on Save would otherwise miss it.
- A field's word ("Due date") becomes a line when it's set. Both are the same
  element, or the focus would be lost as its picker closes.

## Fields

- Clearing the start date also clears the time.
- Repeat end dates before the start are disabled.
- The first link's metadata fills an empty title and the duration
  ([link-parsing.md](./link-parsing.md)).

## Saving

- Save, Mark done and task creation close the editor at once. The shared
  task mutations are optimistic ([state.md](./state.md#saving-a-task)).
- Escape and a press outside do what Save or Add does, and only Cancel drops
  what was typed. A new task without a title just closes. From a subtask they
  go back to its task. If the row goes with the press, both are saved.
- Repeated submits commit once per editor opening. The standalone Create
  Task dialog also closes on submit, so an old save can't reset a reopened
  draft.
- Mark done includes unsaved edits in the same write, after choosing scope
  when needed.
- Save sends only the fields changed in the editor. The others may be
  different by now, on another device or on a later day of the series.

## Repeating tasks

- Editing an occurrence of a series asks **Only this occurrence** or **This
  and following** when the edit could apply beyond it. The question and its
  default come from `scopeToAsk` in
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
  asks to delete. Neither works while a question or Add time is open over
  the editor.
- When the delete question closes, focus returns to the editor if Backspace
  opened it, or to the trash icon if the icon did.
- Opened from command-bar search or the desktop app, the editor scrolls its
  task into view as it opens
  ([command-bar.md](./command-bar.md)).
- The app-wide shortcuts are in [hotkeys.md](./hotkeys.md).

## Phone widths

Below 768px:

- The editor and create popover open above or below their trigger instead
  of beside it, and are at most the screen width minus 16px.
- The task panel folds to its icon rail, so the calendar gets the width. A
  rail icon opens the list full width, with a "Show calendar" button; the
  calendar behind it is clipped and inert. The list folds again on leaving
  the calendar, when the command bar or the **c** key creates an event, and
  when the command bar opens a task or an event on the calendar.
- The fold doesn't change the panel choice saved for wide windows
  (`apps/web/src/state/sidebar.ts`).
