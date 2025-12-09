# Mobile event editor

A Google Calendar event is created and edited on one page
(`apps/native/components/calendar/event-editor.tsx`, with its draft in
`apps/native/hooks/use-event-editor.ts`), pushed over the tabs. What every
pushed page shares is in [mobile.md](./mobile.md#pages-sheets-and-menus).
How each part works, and why, is in its comments; this note holds what they
don't say.

The rules for repeats, scopes and guests are shared with the web:
`packages/state/src/google-event-recurrence.ts`, `series-edit.ts`,
`recurrence-scope-options.ts` and `google-event-guests.ts`.

## Alert

The Alert row saves to Google, as the event's `popup` reminder
(`reminders.overrides`, or `useDefault`). Kompose keeps no alert of its own
for an event, so Google Calendar reminds the same way everywhere. Whether
this phone alerts is Settings → Notifications
([mobile.md](./mobile.md#reminders)).

## Invitations and guests

- **An answer to an invitation is its own write, `events.respond`.** The
  server reads the event again and sends it back to Google with only the
  user's `responseStatus` changed, so an old copy on the phone can't undo
  what the organiser changed meanwhile. It sends `sendUpdates: "all"`, so
  Google tells the organiser as its own apps do.
- An occurrence of a repeating invitation asks Only this occurrence or
  Entire series. There is no "this and following": Google has no such
  answer.
- **A save that added or removed a guest asks "Send invitations?" first,**
  before any question about a repeating event's scope. A save that changed
  no one sends no `sendUpdates`, which Google takes as "none".
- **The web app has no guests UI.** Its saves send an event's guests back
  as they were, or leave them out of a series save, so neither drops them
  (tests in `drop-handlers.test.ts` and
  `packages/google-cal/client.test.ts`).

## Repeating events

Saving a repeating event asks which events the change applies to, in a
native alert (`askEventSaveScope`): Only this occurrence, This and
following, or Entire series. Deleting one asks the same question with all
three scopes. The web asks from the same shared functions.

- An alert can't grey a button out, so it lists only the scopes the save
  can use, and its message says why any are missing
  (`eventSaveDisabledScopes`, `eventSaveDescription`). A changed repeat
  leaves out Only this occurrence. A move to another day leaves out Entire
  series, which keeps the series' date. A new calendar applies to the
  entire series: Google moves a series to another calendar only as a whole.
- When no scope can take the save (the series hasn't loaded, or the edit
  moves both the day and the calendar), the alert says which.
- A series save sends only what changed. An occurrence's unchanged title,
  guests and other details stay out of the series payload.
- The repeat is sent only when the user changed it. The rows parse and
  build the primary rule and keep its unsupported parts and the other
  recurrence lines. Moving the start doesn't rewrite weekdays, month days,
  UNTIL, COUNT or exception dates.
- Entire series applies edited times to the series' first event, keeping
  its date. This and following ends the old series and starts a new one.
- A drag on the calendar asks the same question
  (`apps/native/components/calendar/event-drag.ts`), with all three scopes
  for a new length. Its series loads while the event is lifted; if it
  hasn't loaded by the drop, the alert says so and nothing changes. A
  series change from a drag sends only the new start and end.
