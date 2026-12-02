# Mobile event editor

A Google Calendar event is created and edited in one sheet, a route of its
own, opened from the Calendar tab. The calendar's other overlays (the
visibility picker, a workout's details and the all-day list) are native too;
they and the empty slot's chooser are at the end of this page.

## Where to find it

- Route: `apps/native/app/event.tsx` (`/event`), registered in the root stack
  with the sheet options from `apps/native/lib/stack-options.ts`.
- Editor UI: `apps/native/components/calendar/event-editor.tsx`, with the
  All day, Starts and Ends rows in `event-time-rows.tsx`, the repeat rows in
  `event-repeat-rows.tsx`, the guests in `event-guests.tsx`, and the view of
  an event that can't be changed in `event-details.tsx`.
- Draft and actions: `apps/native/hooks/use-event-editor.ts`.
- Draft types: `apps/native/components/calendar/calendar-editor-types.ts`.
  What a draft's times are as Google takes them:
  `apps/native/components/calendar/event-times.ts`. What a new event's
  typed title sets: `apps/native/components/calendar/event-reading.ts`.
- Form pieces shared with the task editor:
  `apps/native/components/form/form.tsx`.
- Scope question for a repeating event: `apps/native/lib/scope-alert.ts`.
- Shared recurrence logic: `packages/state/src/google-event-recurrence.ts`,
  `packages/state/src/series-edit.ts` and
  `packages/state/src/recurrence-scope-options.ts`.

## Opening it

An event has no address of its own: it comes from Google per calendar and
time window, so `/event` can't load one from an ID. Whoever opens the sheet
sets `eventEditorDraftAtom` to the draft and then pushes `/event`:

- `newEventDraft(calendar, day, minutes)` for a new 30-minute event.
- `draftFromEvent({ accountId, calendarId, event }, timeZone)` for an
  existing one.

`/event` opened with no draft set (from a link, say) goes to the calendar.

## Layout

Top to bottom, each group a card (`FormSection`):

1. **Title and location.** A new event opens with the title focused, and
   reads it as it's typed (see "Typing a whole event"). Both wrap, so a
   long title or a whole address is in sight. While
   the location has focus, places that match what's typed show as rows under
   it; tapping one fills the field. A pin beside a location opens it in Maps.
2. **Schedule.** All day (a switch), Starts and Ends (a date chip, and a time
   chip unless all-day), then Repeat. A chip opens its picker inside the row:
   the iOS calendar for a date, wheels for a time. One picker is open at a
   time. Moving the start keeps the event's length. The end pickers don't
   offer a time before the start, and a start moved past the end takes the
   end with it, so an event can't end before it starts.
3. **Repeat rows**, shown once Repeat isn't "Never": Every (a stepper, 1 to
   99), the weekdays for a weekly repeat with a Weekdays shortcut for Monday
   to Friday, the day for a monthly one, and Ends (never, on a date, or after
   1 to 730 times, as in Google Calendar). A rule the rows can't shape
   (hourly, say) shows as "Custom" with the rule in words under it, and is
   kept as it is.
4. **Calendar, Color and Video call.** Calendar is a native menu of the
   calendars the user can write to, each with its colour; an existing event
   stays within its Google account. Color opens the account's event colours
   under the row, the calendar's own first ("Default"). Video call is "Join
   …" when the event has a link, else a chip that adds a Google Meet link
   when the event saves.
5. **Notes.**
6. **Guests**, when the event has any: each name and what they answered.
   Read-only; guests are changed in Google Calendar.
7. **Delete event**, for an existing event.

Numbers are steppers and choices are native menus, so a value that can't be
saved can't be entered.

### An occurrence's repeat

An occurrence carries no rule of its own; the rule is its series', which can
load after the sheet opens. Until it has, the Repeat row shows what is known
in words and a "Loading…" chip, and the repeat can't be changed (a change
would be made to a rule that may be old). If the load fails, the row says
"The repeat didn't load." (or "didn't refresh.") with a "Try again" chip.
The rest of the form works meanwhile.

### Events that can't be changed

Locked, Gmail and birthday events, and those on a calendar the user can only
view, open as details instead of a form: the title, the time, the repeat in
words, the calendar, a Join chip, the place (opens Maps), the notes, the
guests, and then why it can't be edited. The title bar has ✕ only.

## Typing a whole event

A new event's title is read as it's typed, by the model that reads a new
task's ([mobile.md](./mobile.md#task-parser)): "Lunch with Ana Friday 1pm
45m" sets Starts to Friday at 1:00 PM and Ends to 1:45 PM, and the event
saves as "Lunch with Ana". "Standup every weekday 9am 15m" also sets Repeat
to weekly on Monday to Friday.

- **The day, the start time, the length and a repeat are read**, because
  those are the fields an event has for what the model reads. A day alone
  keeps the time the sheet opened with, and a time alone keeps the length.
  Tags, a due date and notes stay in the title as words: "Review Thursday
  2pm #work" saves as "Review #work" (`titleWithout` in
  `packages/task-parser/src/fields.ts`).
- **A repeat becomes the event's rule** (`repeatRule` in `event-reading.ts`):
  daily, weekly on the days named, monthly on a day, or yearly, every so
  many, ending after a number of times or on a date ("until Jan 31"). The
  Repeat rows show it and can change it, and the line under the title says
  it in words. A day that is the start's own isn't written into the rule,
  as the rows leave it out, so moving the start moves the series.
- **A repeat counts from the day the sheet opened on**, not from today,
  unless the title gives it a start ("starting tomorrow"): "every 2 weeks"
  typed in Thursday's slot repeats on Thursdays from that one, and "every
  Monday" starts on the Monday after it.
- **A repeat the model can't resolve stays in the title**: "Book club first
  Monday of every month" keeps its words and Repeat stays "Never". Starts
  still moves to that first Monday, where the Repeat rows offer "The 1st
  Mon".
- **The title field keeps what was typed.** A line under it, "Saves as …",
  gives the title that will be saved when it differs (`FormTitleReading`,
  which the new-task sheet shows too).
- **A title that would be empty isn't read.** The model takes "Lunch" alone
  as a time, noon. It is the title instead, and the event keeps the time of
  the slot that was tapped. The same goes for "Lunch Friday at 1", which
  the model reads as all time; "Lunch with Ana Friday at 1" is read.
- **A field set by hand stays.** `useEventEditor` keeps only the user's own
  changes (`EventEdits`) and lays them over the reading, as `useTaskEditor`
  does. An end time set by hand stays when "45m" is typed after it.
- **✓ before the model has loaded** waits for the reading, then saves. The
  sheet has already closed.
- **Editing an existing event reads nothing** and doesn't load the model
  (`EventEditor` and `NewEventEditor` in `event-editor.tsx`).

## Closing and saving

- **✓** saves and closes at once. Writes are optimistic; a failed write rolls
  back and shows the app's error alert, which says what didn't happen
  ("Couldn't save your changes to the event."). It is off until the event has
  a title and something has changed.
- **✕** closes. With unsaved changes it asks "Discard changes?" first, and a
  swipe down doesn't close the sheet. With none, one swipe down closes it.
- A new calendar is a second write after the save, with the ID the save
  returned. If the edits save and the move doesn't, the alert says so.
- Timed saves send `start.timeZone` and `end.timeZone`. `draftTimes` keeps an
  unchanged instant during the hour a DST change repeats, and sends one date
  form per end.

## Repeating events

Saving a repeating event asks which events the change applies to, in a native
alert (`askScope`): Only this occurrence, This and following, or Entire
series. Cancel goes back to the editor with the edits kept.

- An alert can't grey a button out, so it lists only the scopes the save can
  use, and its message says why any are missing
  (`eventSaveDisabledScopes`, `eventSaveDescription`). A changed repeat
  leaves out Only this occurrence. A move to another day leaves out Entire
  series, which keeps the series' date. A new calendar applies to the entire
  series: Google moves a series to another calendar only as a whole.
- When no scope can take the save (the series hasn't loaded, or the edit
  moves both the day and the calendar), the alert says which, with "Try
  again" when the series failed to load.
- A series save sends only what changed, with edited times directly. An
  occurrence's unchanged title, guests and other details stay out of the
  series payload.
- The repeat is sent only when the user changed it. The rows parse and build
  the primary rule and keep its unsupported parts and the other recurrence
  lines. Moving the start doesn't rewrite weekdays, month days, UNTIL, COUNT
  or exception dates.
- Entire series applies edited times to the series' first event, keeping its
  date. This and following ends the old series and starts a new one.

Deleting a repeating event asks the same question with all three scopes.
Deleting any other event asks for confirmation, since there's no undo.

Dropping a repeating event after a drag on the calendar, of the event or of
a handle on its top or bottom edge
(`apps/native/components/calendar/event-drag.ts`), asks the save's question
too, from the same shared functions: all three scopes for a new time or
length, and no Entire series for a move to another day. The series loads
while the event is lifted. If it hasn't loaded by the drop, the alert says
so and nothing changes; picking the event up again loads it again. A series
change sends only the new start and end.

## The calendar's other overlays

- **Empty slot** (`apps/native/components/calendar/slot-chooser.tsx`).
  Tapping an empty slot draws an outline of a 30-minute block at the
  15-minute slot under the finger, labelled with its start time, and a bar
  with two buttons, Event and Task, beside it, placed where it covers no
  block ([mobile.md](./mobile.md) has the rule). Event opens `/event` with
  a 30-minute draft on the first writable visible calendar; with none, it
  is dimmed and a tap on it says why. Task opens
  `/task/new?startDate=…&startTime=…`. Both push their route in the press
  handler, so the sheet starts rising at once, and the outline fades out
  under it. A touch anywhere else removes it (the screen's `onTouchStart`
  clears it, which covers a scroll, a page swipe and a tap on another slot,
  which moves it there), and so does leaving the tab.
- **A day header, for VoiceOver.** VoiceOver can't tap an empty slot, so a
  day header's activate action asks the same question in the iOS action
  sheet (`ActionSheetIOS`), titled with the day and time.
- **Calendars** (`apps/native/components/calendar/calendars-menu.tsx`), a
  submenu of the header's ⋯ menu: every calendar by Google account, ticked
  while it shows, then "Hide all" or "Show all". Choosing one shows or hides
  it at once and closes the menu, and the choice is saved on the phone
  (`visibleCalendarsAtom`). "Show all" saves no list, so a calendar added
  later shows too. Until every account's list has loaded
  (`googleCalendarsLoadingAtom`) the calendars are greyed and don't answer:
  with nothing saved, the first one chosen saves every calendar but that
  one, and a list of the calendars loaded so far would hide the rest for
  good.
  - It was a sheet opened from "Calendars…" in that menu. iOS runs a menu
    item's action only once the menu has finished closing, about 330 ms
    after the tap, so the sheet could not start to rise sooner than that.
    A submenu opens at the touch. The sheet's colour dots went with it: a
    menu item shows a tick or an icon, not both.
- **Workout** (`apps/native/app/workout/[id].tsx`, `/workout/<id>`), from a
  workout's block: when it was, strain and calories, and which app it came
  from. Read-only.
- **All-day events.** A day with more all-day events than fit shows "+N
  more", a native menu that lists every all-day event of that day; picking
  one opens it.

Calendars and Workout are short and have nothing to type, so they use
`useShortSheetScreenOptions`: a form sheet as tall as its content, with a
grabber, which one fling down closes. A list longer than 85% of the screen
scrolls inside a sheet of that height.

## Quick QA checklist

- An empty slot shows the outline with Event and Task above it; each opens
  with the slot's day and time filled in, with no bare calendar in between.
  A scroll, a swipe, another tab or a tap elsewhere removes it.
- "Lunch with Ana Friday 1pm 45m" in a new event sets Starts and Ends and
  saves as "Lunch with Ana"; an end time set by hand stays.
- "Yoga every Tue and Thu 6pm" sets Repeat to Weekly on Tuesday and
  Thursday, says so under the title, and saves as "Yoga".
- Each picker opens in its row and closes when another opens.
- The end can't be set before the start; moving the start keeps the length.
- ✓ closes at once and the calendar shows the change.
- Saving a repeating event asks for scope; Cancel keeps the edits. Moving an
  occurrence to another day leaves out Entire series and says why.
- A held event drags to a new time and to another visible day and stays
  where it is dropped. A repeating one asks for scope on drop, and Cancel
  leaves it where it was.
- A held event that is let go stays lifted with a handle on its bottom
  edge; dragging the handle changes the end, with the same scope question.
- Deleting a repeating event asks for scope; deleting another asks to
  confirm.
- With changes, swipe down does nothing and ✕ asks; without, one swipe
  closes.
- An occurrence opened before its series loads shows "Loading…" on Repeat
  and still saves its other fields.
- A birthday or view-only event opens as details with the reason at the end.
- The Calendar menu shows colour dots and, for an existing event, the same
  account's calendars only.
- The Calendars submenu shows and hides calendars at once.
