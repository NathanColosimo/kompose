# Mobile event editor

A Google Calendar event is created and edited on one page
(`apps/native/components/calendar/event-editor.tsx`, with its draft in
`apps/native/hooks/use-event-editor.ts`), pushed over the tabs. A new event
is typed into the composer instead, which opens the page when asked. What
every pushed page shares is in
[mobile.md](./mobile.md#pages-sheets-and-menus). How each part works, and
why, is in its comments; this note holds what they don't say.

The rules for repeats and scopes are shared with the web:
`packages/state/src/google-event-recurrence.ts`, `series-edit.ts` and
`recurrence-scope-options.ts`.

## The composer

`EventComposer` is the task composer's card
([mobile-task-editor.md](./mobile-task-editor.md#the-composer)) with an
event's chips.

- **A notice says what was added**, with Undo (`UndoNotice`). In a busy
  hour the new block hides behind a "+N" and only the count changes, so
  without it nothing said the event was there.
- The page that ⤢ opens doesn't focus its title. Letting it take the
  keyboard was tried: iOS carried the composer's keyboard out with the
  calendar under the page, and the page's own came up about 0.45 s after
  the slide.

## Repeating events

Saving a repeating event asks which events the change applies to, in a
native alert (`askEventSaveScope`): Only this occurrence, This and
following, or Entire series. Deleting one asks the same question with all
three scopes. The web asks from the same shared functions.

- An alert can't grey a button out, so it lists only the scopes the save
  can use, and its message says why any are missing
  (`eventSaveDisabledScopes`, `eventSaveDescription`). A changed repeat
  leaves out Only this occurrence. A move to another day leaves out Entire
  series, which keeps the series' date, and, when the repeat doesn't fall on
  that day, This and following too, unless the series goes along
  (`seriesOnMove`). A new calendar applies to the entire series: Google moves
  a series to another calendar only as a whole.
- When no scope can take the save (the series hasn't loaded, or the edit
  moves both the day and the calendar), the alert says which.
- A save sends only what the user changed (`eventChanges`), so an
  occurrence's own title, guests and other details stay out of its series.
- The repeat is sent only when the user changed it. The rows parse and
  build the primary rule and keep its unsupported parts and the other
  recurrence lines. Moving the start doesn't rewrite weekdays, month days,
  UNTIL or COUNT, with one exception: a weekly series on
  one day, with no end, goes along to the new day (`movedSeries`). On
  several days, which of them should move would be a guess; with an end
  date, a later day could cut off the last meeting. Exception dates take
  the new time, or they would no longer name an event.
- Entire series applies edited times to the series' first event, keeping
  its date unless the series goes along. This and following ends the old
  series and starts a new one, at the series' own day and time unless the
  time was edited: an occurrence that was moved before goes back to them. With
  an edited time it stays on its day, if the repeat has that day
  (`seriesChanges`). On the first event no series is left to end, so the whole
  one starts on the new day.
- With the repeat set to none, This and following leaves that event alone
  and as it is, after the old series. Entire series leaves only its first
  event.
- A drag on the calendar asks the same question
  (`apps/native/components/calendar/event-drag.ts`), with all three scopes
  for a new length. Its series loads while the event is lifted; if it
  hasn't loaded by the drop, the alert says so and nothing changes.
