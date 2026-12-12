# Hotkeys

Keyboard shortcuts of the web app, with `react-hotkeys-hook`. The global ones are `apps/web/src/components/hotkeys/calendar-hotkeys.tsx`.

## Global Hotkeys

These hotkeys work anywhere in the app, except when typing in input fields (unless noted), inside a dialog or popover (the command bar, an editor), or on a key another control already handled (arrow keys on a popover's tabs).

| Key       | Action                                 |
| --------- | -------------------------------------- |
| `⌘K`      | Open command bar (works in inputs too) |
| `c`       | New event at the next half hour today (9 AM tomorrow once today is over; else 9 AM on the first visible day); also "Create event" in the command bar. Without a Google calendar, the create popover's Event tab says why. The grid's time slots are mouse-only, so this is the keyboard and screen-reader path. |
| `1` - `7` | Set visible days count (1-7 days)      |
| `w`       | Week view (Sunday through Saturday when seven days fit, also **7**)                     |
| `t`       | Go to today and switch sidebar to Today |
| `i`       | Switch sidebar to Inbox                |
| `l`       | Toggle left sidebar                    |
| `r`       | Toggle right sidebar                   |
| `s`       | Toggle both sidebars (synced)          |
| `←`       | Navigate back by visible days count    |
| `→`       | Navigate forward by visible days count |
| `Shift+←` | Navigate back 1 day except in a full week                    |
| `Shift+→` | Navigate forward 1 day except in a full week                 |

Month pages by month. Inside the month grid, arrows move focus by a day or a week and Escape closes the list. Agenda has no pages. Calendar arrows, including Shift with an arrow, leave it in place.

## iPad (native app)

The workspace (a window at least 700 pt wide) answers the global hotkeys
above from a hardware keyboard, and `⌘↩` in a page that can be saved; the
phone layout has none. The table is `KEYS` in
`apps/native/components/workspace/shortcuts.tsx`. Where it differs from the
web:

- `r` and `s` have no right sidebar to toggle: the inspector opens with a
  page. The phone layout offers 1 to 3 days, so it shows at most 3 of a
  larger count.
- `←` and `→` turn a page of the view shown (a month in Month, nothing in
  the agenda); `Shift+←` and `Shift+→` move a day only where the days aren't
  whole weeks.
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
