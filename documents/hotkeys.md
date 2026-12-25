# Hotkeys

Keyboard shortcuts of the web app, with `react-hotkeys-hook`. The global ones are `apps/web/src/components/hotkeys/calendar-hotkeys.tsx`.

## Global Hotkeys

These hotkeys work anywhere in the app, except when typing in input fields (unless noted), inside a dialog, popover or menu (the command bar, an editor, a task's right-click menu or its delete question), or on a key another control already handled (arrow keys on a popover's tabs).

| Key       | Action                                 |
| --------- | -------------------------------------- |
| `⌘K`      | Open command bar (works in inputs too) |
| `⌘Z`      | Undo the last tick, move or delete of a task since the page was opened, one more each time. In a text field it's the browser's. |
| `c`       | New event at the next half hour today (9 AM tomorrow once today is over; else 9 AM on the first visible day); also "Create event" in the command bar. Without a Google calendar, the create popover's Event tab says why. The grid's time slots are mouse-only, so this is the keyboard and screen-reader path. |
| `1` - `6` | Show 1 to 6 days from the selected date (also leaves the agenda or month) |
| `7`, `w`  | Week, Sunday to Saturday around the selected date |
| `t`       | Go to today and switch sidebar to Today |
| `i`       | Switch sidebar to Inbox, opening it    |
| `u`       | Switch sidebar to Upcoming, opening it |
| `l`       | Toggle left sidebar                    |
| `r`       | Toggle right sidebar                   |
| `←`       | Navigate back by visible days count (a month in Month, nothing in the agenda) |
| `→`       | Navigate forward by visible days count (a month in Month, nothing in the agenda) |
| `Shift+←` | Navigate back 1 day (not in Week or Month) |
| `Shift+→` | Navigate forward 1 day (not in Week or Month) |

`t`, `i` and `u` also put the focus in that list: on its first task, or the
one last used if the list was already open. There `↑`, `↓`, `Home` and `End`
move from task to task, `Space` ticks one or takes its tick back, and `Enter`
opens it. Tab stops at one task and then leaves the list.

`x`, `⌘`-click or `Ctrl`-click selects a task or takes it off. `Shift` with
`↑`, `↓`, `Home`, `End` or a click selects all from the last one selected to
there, and `⌘A` / `Ctrl+A` selects the whole list. `Esc` or a click beside the
tasks ends it. Until then a tap on a touch screen selects too, as a finger has
no key to hold.

`s` gives the selected tasks a day, and `Backspace` or `Delete` asks to delete
them. Until several are selected, they take the task that has the focus. With
one selected, a focus that a click left on another task doesn't count: it has
no ring.

In the agenda, `Space` on a task's row ticks it, and `Enter` opens it. In
Month, the arrow keys move the selected day by a day or a week once a day
has focus; `Enter` lists its items under the grid, and on the day listed
opens it; `Esc` closes the list.

## iPad (native app)

The workspace (a window at least 700 pt wide) answers the global hotkeys
above from a hardware keyboard, and `⌘↩` in a page that can be saved; the
phone layout has none. The table is `KEYS` in
`apps/native/components/workspace/shortcuts.tsx`. Where it differs from the
web:

- `r` has no right sidebar to toggle: the inspector opens with a page. The
  phone layout offers 1 to 3 days, so it shows at most 3 of a larger count.
- `←` and `→` turn a page of the view shown (a month in Month, nothing in
  the agenda).
- `t`, `i` and `u` only show their list.
- `Esc` closes the task or event composer as a tap outside it does, then
  the open page, Settings or the Calendars popover. `⌘↩` adds from a
  composer too.
- `Delete` (Backspace) asks to delete the page's task, event or tag, as its
  ••• menu's Delete does.
- A key with no modifier is a focused text field's, so the keys are
  withheld while one is typed in. While Settings, the Calendars popover, a
  composer or the command bar is open only its own keys are answered, in its
  fields too, as inside the web's dialogs.

## Contextual Hotkeys

These hotkeys only work in specific contexts.

### Command Bar

See [command-bar.md](./command-bar.md#keyboard-navigation) for navigation within the palette.

### Creation forms

**Cmd+Enter** / **Ctrl+Enter** saves from the sidebar `CreateTaskForm` dialog and the calendar `EventCreationPopover`, including when focus is inside a form field.

### Edit Popover (Task or Event)

When an edit popover is open:

| Key                    | Action                                  |
| ---------------------- | --------------------------------------- |
| `Backspace` / `Delete` | Delete item (shows confirmation dialog) |

> **Note:** Delete hotkey is disabled when focus is on text inputs to allow normal editing.

## Notes

- Global hotkeys use `enableOnFormTags: false`, except `⌘K`, which also works in inputs
- Delete hotkeys skip `<input>` and `<textarea>`; the task editor also skips `<select>`
- Mac's "delete" key maps to `backspace`, so both are registered for cross-platform support
