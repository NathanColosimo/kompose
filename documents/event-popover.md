# Event Editor (web)

The inline editor for Google Calendar events, in **create** and **edit**
modes: `apps/web/src/components/calendar/events/event-edit-popover.tsx`.
Create mode runs inside `EventCreationPopover`
(`components/calendar/event-creation/event-creation-popover.tsx`), which
opens after a click and drag on the grid, from **New event**, the **c** key, or from the
command bar.

## Saving (edit mode)

- **Save only submits if the user edited something.** "Edited" means any
  interaction, even a value changed and changed back. Opening and closing
  without edits calls nothing.
- **The editor stays open until the save succeeds** ("Saving…", fields
  read-only). A failure keeps it open with the edits and shows an error
  toast. If the edits saved but the move to another calendar that followed
  didn't, the toast says that instead, and Save tries again. The mutations'
  side of this is `HeldSave`; see [state.md](./state.md#events).
- **Escape and a click outside ask "Discard changes?"**, in both this editor
  and the task editor, and in the forms that create one, as the iPhone app
  does. They ask only when something differs: a value changed and changed
  back doesn't. **Cancel discards at once.**
- **A form that ends before it starts can't be saved by any path** (Save,
  Cmd+Enter, Add Google Meet, the create popover's Add): the request is
  `invalid`, and the form shows "Ends before it starts."
- **Add Google Meet saves the event,** since Google creates the meeting on
  save ([meeting-links.md](./meeting-links.md)).
- Failed saves, creates, moves and deletes use the app's normal error
  toast. A failed recurring delete keeps its scope dialog open.

## Invitations

- **An answer is its own write, `events.respond`,** apart from the form's
  Save. Google gets only the user's own entry, with `attendeesOmitted: true`:
  it changes that guest's answer and keeps the others, so an old copy here
  can't undo what the organizer changed.
- **`sendUpdates: "all"`, always,** so Google tells the organizer, as its own
  apps do. Its default emails only guests who don't use Google Calendar.

## Guests

- **Only the organizer changes them.** A change to a guest's own copy of an
  invitation stays on that copy.
- **A save changes guests only by those added and removed (`guests`).** Google
  replaces the whole list, so every save sends back the one Google has, with
  those changes: a guest invited elsewhere since, an answer or a "+1" stays.
- **It asks whether to email the guests when they can see the change,** and each
  write of the save carries the answer, a move to another calendar too. A
  repeating event asks with a box in the scope question, so there's one
  question. A color is only the user's own and sends "none", but not for "This
  and following": that makes a new series, which guests get as a new invitation.
- **"Don't send" is `externalOnly`,** as in Google Calendar. Its guests see a
  change without an email; for all others the email is the only way to hear of
  it. With "none" they'd come at the old time. It's Google's default too, so
  drags and the phone, which don't ask, leave it out.
- **Suggested guests come only from events in memory.** Google's contacts would
  need one more permission, and nobody's address is kept on the device.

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

### A "following" write that fails part way

`GoogleCalendar` in `packages/google-cal/src/client.ts` implements
`following` updates and moves on the server. If the master is truncated but
creating the replacement series fails, it tries to put the master's
recurrence back (best effort).

## Create mode

- The popover has `Event` and `Task` tabs, with Cancel and Add under them; the
  forms have no buttons of their own. A slot click opens on
  `Event` the first time, and after that on whichever the user last chose.
  Explicit event requests open on `Event`.
- A third tab, **Pick a task**, lists the tasks still to do with no time, in
  the phone's groups (`packages/state/src/slot-tasks.ts`), with a search.
  Choosing one schedules it at the slot with its own length; Add is off, and
  the tab is never the one the popover reopens on. Both drafts stay as they
  were.
- **Switching tabs keeps** the title, description, start date and time, and
  duration. Everything else goes back to the target form's defaults
  (location, colour, repeat, all-day and meeting on the event; tags, links,
  due date and repeat on the task).
- An event needs a title to save.
- **The Event tab reads its title** with the command bar's parser
  ([command-bar.md](./command-bar.md#create-task)): "Lunch Friday 1pm",
  "Offsite tomorrow all day", "Standup every weekday 9:30" set the day,
  time, all day and repeat, and the event saves without those words. A
  time, day, all-day or repeat the user sets by hand wins over the title,
  and back from the Task tab a time set by hand on either tab stays while
  the title gives all day and the repeat again. A place or a person stays
  in the title: the model has no labels for them, so filling Location or
  guests would need new training data. Add waits for a reading already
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
