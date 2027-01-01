# Event Editor (web)

The inline editor for Google Calendar events, in **create** and **edit**
modes: `apps/web/src/components/calendar/events/event-edit-popover.tsx`.
Create mode runs inside `EventCreationPopover`
(`components/calendar/event-creation/event-creation-popover.tsx`), which
opens after a click and drag on the grid, from **New event**, the **c** key, or from the
command bar.

## The form

- The order is what an event is opened for: when, the call, where, with whom.
  Notes come after the guests, or a long invitation text would push Join down.
- One button is dark. From ten minutes before the start until the end that's
  Join, as long as there's nothing to save, and otherwise Save. Only the color
  changes, so Join is always in the same place.

## Saving (edit mode)

- **Save only submits if something differs from the event.** A field put back
  as it was is no edit, and the ones not edited follow the event if it changes
  meanwhile.
- **The editor stays open until the save succeeds** ("Saving…", fields
  read-only). A failure keeps it open with the edits and shows an error
  toast. If the edits saved but the move to another calendar that followed
  didn't, the toast says that instead, and Save tries again. The mutations'
  side of this is `HeldSave`; see [state.md](./state.md#events).
- **Cancel, Escape and a click outside discard the edits,** and so does a
  pick in the command bar. Opening the bar doesn't: it goes over the editor.
- **A form whose times can't be saved is stopped on every path** (Save,
  Cmd+Enter, the create popover's Save), and says why. The check and its
  words are shared with the iPhone app (`eventSaveBlockedReason`).
- Failed saves, creates, moves and deletes use the app's normal error
  toast. A failed recurring delete keeps its scope dialog open.

## Repeating events

Save on a repeating event asks for the scope in a dialog over the editor:
Only this occurrence, This and following, or Entire series. Cancel goes back
to the editor with the edits. Which scopes are offered, what a series save
sends and how the repeat is kept are shared with the iPhone app; the rules
are in [mobile-event-editor.md](./mobile-event-editor.md#repeating-events).
The differences here:

- The dialog greys out a scope a save can't use, where the phone's alert
  leaves it out.
- An occurrence doesn't carry its rule. The series master is fetched when
  the editor opens (`useRecurringEventMaster`) and fills the repeat editor;
  the scope dialog waits for it.

### Moving to another calendar

- The calendar picker in the form does it: Save sends the update and then
  the move.
- **A calendar-only change sends only a move,** keeping the series' own
  times and details. Picking another calendar and then the original, with
  no other edit, sends nothing.
- A recurring event's new calendar applies to the entire series: Google
  moves a series only as a whole.

## Create mode

- The popover has `Event` and `Task` tabs. A slot click opens on
  `Event` the first time, and after that on whichever the user last chose.
  Explicit event requests open on `Event`.
- A third tab, **Pick a task**, lists the tasks still to do with no time, in
  the phone's groups (`packages/state/src/slot-tasks.ts`), with a search.
  Choosing one schedules it at the slot with its own length; there is no
  Save, and the tab is never the one the popover reopens on. Both drafts
  stay as they were.
- **Switching tabs keeps** the title, description, start date and time, and
  duration. Everything else goes back to the target form's defaults
  (location, colour, repeat, all-day and meeting on the event; tags, links,
  due date and repeat on the task), except the task's checklist, which waits
  in the Task tab.
- An event needs a title to save.
- **The Event tab reads its title** with the command bar's parser
  ([command-bar.md](./command-bar.md#create-task)): "Lunch Friday 1pm",
  "Offsite tomorrow all day", "Standup every weekday 9:30" set the day,
  time, all day and repeat, and the event saves without those words. A
  time, day, all-day or repeat the user sets by hand wins over the title,
  and back from the Task tab a time set by hand on either tab stays while
  the title gives all day and the repeat again. A place or a person stays
  in the title: the model has no labels for them, so filling Location or
  guests would need new training data. Save waits for a reading already
  running, but not for the model's first download: until the model loads,
  the title saves as typed. The iPhone's composer reads the same way
  (`packages/state/src/event-reading.ts`).
- **An event create waits for the server** ("Saving…", read-only) and keeps
  a failed draft. A task create closes at once and is optimistic.
- With no calendar to write to, it opens on Task and its Event tab says why
  (`eventCreationBlockedReason`).
- `DaysView` holds the creation state (`useEventCreationState`) and
  provides it through `EventCreationContext`.
- The save shortcut is in [hotkeys.md](./hotkeys.md#creation-forms).
