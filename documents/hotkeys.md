# Hotkeys

Keyboard shortcuts for Kompose calendar. Implemented using `react-hotkeys-hook`.

## Global Hotkeys

These hotkeys work anywhere in the app, except when typing in input fields (unless noted), inside a dialog or popover (the command bar, an editor), or on a key another control already handled (arrow keys on a popover's tabs).

| Key       | Action                                 |
| --------- | -------------------------------------- |
| `⌘K`      | Open command bar (works in inputs too) |
| `c`       | New event at the next half hour today (9 AM tomorrow once today is over; else 9 AM on the first visible day); also "Create event" in the command bar. Without a Google calendar, the create popover's Event tab says why. The grid's time slots are mouse-only, so this is the keyboard and screen-reader path. |
| `1` - `7` | Set visible days count (1-7 days)      |
| `w`       | Week view (7 days)                     |
| `t`       | Go to today and switch sidebar to Today |
| `i`       | Switch sidebar to Inbox                |
| `l`       | Toggle left sidebar                    |
| `r`       | Toggle right sidebar                   |
| `s`       | Toggle both sidebars (synced)          |
| `←`       | Navigate back by visible days count    |
| `→`       | Navigate forward by visible days count |
| `Shift+←` | Navigate back 1 day                    |
| `Shift+→` | Navigate forward 1 day                 |

## iPad (native app)

With a hardware keyboard on an iPad in the workspace layout. Holding ⌘ lists
them. `apps/native/components/workspace/shortcuts.tsx` lists the keys, and the
local Expo module `apps/native/modules/key-commands` registers them with iOS.

| Key | Action |
| --- | --- |
| `⌘N` | New task |
| `⌘⇧N` | New event |
| `⌘F` | Search tasks |
| `⌘T` | Go to today |
| `⌘⇧T` | Go to a date |
| `⌘←` / `⌘→` (also `←` / `→`) | Previous / next days |
| `⇧←` / `⇧→` | Back / forward one day |
| `⌘1` - `⌘7` | Show 1–7 days |
| `⌘⇧M` | Month |
| `⌘⇧A` | Agenda |
| `⌥⌘1` / `⌥⌘2` / `⌥⌘3` | Inbox / Today's tasks / Upcoming tasks |
| `⌃⌘S` | Show or hide the sidebar |
| `⌘,` | Settings |
| `⌘K` | Search and commands (the command palette; also the calendar's Search) |
| `⌘↩` | Save the open task or event |
| `Esc` | Close the open page, or the palette |
| `⌘W` | Close the open page |
| `↑` / `↓`, `↩` | In the palette: move, run |

On iPadOS 26 the same commands are in the menu bar (tap the app's name at
the top of the screen, or hold ⌘): File (New Task, New Event, Save, Close Page), Edit
(Search Tasks, Search and Commands), View (1–7 days, Month, Agenda, the sidebar), a Go menu
(Today, Go to Date…, Previous, Next, the three lists) and Settings… in the app menu. Each
shortcut names its menu in `shortcuts.tsx` (`menu`); the module builds the
menus with `UIMainMenuSystem` and drops the system's text formatting,
sidebar, inspector, toolbar, new window, document, printing and find items,
whose names and keys clashed with these: with the system's New Window (⌘N)
and Find (⌘F) kept, iPadOS left Kompose's File and Edit items out. A command
in a menu is listed once, under its menu.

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

## Implementation

- **Global hotkeys:** `apps/web/src/components/hotkeys/calendar-hotkeys.tsx`
- **Command bar:** `apps/web/src/components/command-bar/`
- **Task delete:** `apps/web/src/components/task-form/task-edit-popover.tsx`
- **Event delete:** `apps/web/src/components/calendar/events/event-edit-popover.tsx`

## Notes

- Global hotkeys use `enableOnFormTags: false`, except `⌘K`, which also works in inputs
- Delete hotkeys skip `<input>` and `<textarea>`; the task editor also skips `<select>`
- Mac's "delete" key maps to `backspace`, so both are registered for cross-platform support
