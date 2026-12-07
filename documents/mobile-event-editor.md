# Mobile event editor

A Google Calendar event is created and edited on one page, a route of its
own, pushed over the tabs from the Calendar tab. What else the calendar
opens (the visibility picker, a workout's details and the all-day list) is
native too; they and the empty slot's chooser are at the end of this page.

## Where to find it

- Route: `apps/native/app/event.tsx` (`/event`), registered in the root stack
  with `usePageScreenOptions` from `apps/native/lib/stack-options.ts`.
- Editor UI: `apps/native/components/calendar/event-editor.tsx`, with the
  All day, Starts and Ends rows in `event-time-rows.tsx`, the repeat rows in
  `event-repeat-rows.tsx`, the guests in `event-guests.tsx`, and the view of
  an event that can't be changed in `event-details.tsx`.
- Composer, how a new event is added: `apps/native/components/calendar/event-composer.tsx`,
  mounted by the calendar screen, on the card in
  `apps/native/components/composer.tsx` that the task composer uses too.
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
- Guests and answers: `packages/state/src/google-event-guests.ts` (who is
  invited, the user's own answer, which addresses can be added) and
  `respondToGoogleEventMutationOptions` in
  `packages/state/src/hooks/use-google-event-mutations.ts`.

## Opening it

An event has no address of its own: it comes from Google per calendar and
time window, so `/event` can't load one from an ID. Whoever opens the page
sets `eventEditorDraftAtom` to the draft and then pushes `/event`:

- The composer's expand button, for a new event: the composer's draft (its
  30 minutes at the slot or where + put it, on the calendar it shows), with
  `/event?title=…&without=…`: what was typed, and the parts of its reading
  taken off, joined with commas (`start`, `duration`), as `/task/new`
  takes them.
- `draftFromEvent({ accountId, calendarId, event }, timeZone)` for an
  existing one.

`/event` opened with no draft set (from a link, say) goes to the calendar.

## The composer

The calendar's +, in every view, and the slot chooser's Event open a card on
top of the keyboard, over the calendar: `EventComposer`, the task composer's
card ([mobile-task-editor.md](./mobile-task-editor.md#the-composer)) with an
event's chips. It is the way a new event is added; the page is one tap
further, for guests, a place or notes.

- **One field, read as it's typed**, as the page's title is (see "Typing a
  whole event"): "Lunch with Sam tomorrow 1pm for 1h" is Tuesday 1 to 2 PM,
  and saves as "Lunch with Sam".
- **Chips under the field.** When ("Tue, Dec 8 · 1 – 2 PM"), a repeat when
  one was read, and the calendar. With nothing read, When is where the
  event opened: the slot that was tapped, or for + the next half hour on
  today when today is in view and on the first day in view otherwise
  (`createFromHeader` in `calendar.tsx`), 30 minutes long. A time typed in
  the title replaces it.
- **A tap on a chip the title set takes it off** and leaves its words in the
  title, as on Tasks: When gives back the day, the time and the length, and
  the repeat goes with them. A When the title didn't set has no ×: an event
  has to have a time.
- **The calendar chip is a native menu** of the calendars the user can
  write to, as the page's Calendar row is; the keyboard stays up under it.
  It opens on the first calendar shown on the calendar that the user can
  write to.
- **Add, or Return, saves** through the page's own create
  (`useEventEditor`), optimistically, with the app's error alert. The phone
  taps lightly, VoiceOver says what was added and when, and the composer
  closes: events come one at a time. Its text stays in the card as it goes
  down and is cleared at the next open.
- **The user sees where it went.** A day not in view comes into view (the
  first day of the grid, the picked day in Month, the start of the
  agenda), and the grid's hours scroll to the block when it is off screen
  (`showAddedEvent` in `calendar.tsx`). There is no Undo: the block is in
  sight at once, and a tap on it opens Delete. A line like Tasks' "Added
  to …" would have no place to stay, since the composer has closed.
- **The expand button** pushes the New event page with the title, the
  chips taken off and the calendar. The keyboard goes down as the page
  slides in, as with Tasks' composer, and the page doesn't focus its
  title: the page is opened for the fields under it. Letting the page's
  title take the keyboard was tried: iOS carried the composer's keyboard
  out with the calendar under the page, and the page's own came up about
  0.45 s after the slide, without rising.
- **Closing**: a tap on the calendar behind, a swipe down on the card, or
  putting the keyboard away. Text that wasn't added stays for the next
  open; emptying the field puts back the chips that were taken off.
- When no event can be made (no shown calendar the user can write to), +
  opens the action sheet that says why and offers a task, as before, and
  the chooser's Event is dimmed.

It opened the New event page before. The page slid in and only then did
iOS bring its keyboard up, so a new event took two motions and settled 1.1
to 1.5 s after the tap the first time after a launch.

## Layout

The page uses the whole screen
([mobile.md](./mobile.md#app-structure--navigation) has the rules every
page follows). The bar holds back at the left and, at the right, ✓ and
before it a ••• menu with Delete event (an existing event only). Top to
bottom:

1. **Title**, the page's heading: 26pt, in the serif, written in place, with
   no card around it. A new event opens with the title focused, or with
   the composer's text in it and the keyboard down, and reads it as it's
   typed (see "Typing a whole
   event"). An invitation has
   **Going?** under it (see "Invitations").
2. **Schedule**, a card (`FormSection`), as is each group below. All day (a
   switch), Starts and Ends (a date chip, and a time
   chip unless all-day), then Repeat and, after its rows, Alert. A chip
   opens its picker inside the row:
   the app's month of days for a date (`DayPicker`, see
   [mobile.md](./mobile.md#picking-a-day)), iOS wheels for a time. One
   picker is open at a time. Moving the start keeps the event's length. The end
   pickers don't offer a day or a time before the start (earlier days are
   dimmed and the months stop at the start's), and a start moved past the
   end takes the end with it, so an event can't end before it starts. The
   end date of a repeat is picked from the same month of days, from the
   event's day on.
3. **Repeat rows**, shown once Repeat isn't "Never": Every (a stepper, 1 to
   99), the weekdays for a weekly repeat with a Weekdays shortcut for Monday
   to Friday, the day for a monthly one, and Ends (never, on a date, or after
   1 to 730 times, as in Google Calendar). A rule the rows can't shape
   (hourly, say) shows as "Custom" with the rule in words under it, and is
   kept as it is.
   **Alert** (`event-alert-row.tsx`) is a native menu of when Google
   Calendar reminds of the event: "Calendar default (10 minutes before)",
   naming the event's calendar's own default, None, at the time of the
   event, 5, 10, 15 or 30 minutes, 1 hour or 1 day before. An all-day event
   offers 9:00 AM one, two or seven days before instead. The choice is saved
   to Google as the event's `popup` reminder (`reminders.overrides`, or
   `useDefault`), so Google Calendar reminds the same way everywhere; email
   reminders set in Google Calendar are kept. A reminder set there that
   isn't one of these shows as its own choice, and several show as
   "2 alerts", kept until another choice is made. Whether this phone alerts
   is Settings → Notifications (see "Reminders" in mobile.md).
4. **Location, Calendar, Color and Video call.** The location wraps, so a
   whole address is in sight. While it has focus, places that match what's
   typed show as rows under it; tapping one fills the field. A pin beside a
   location opens it in Maps. Calendar is a native menu of the
   calendars the user can write to, each with its colour; an existing event
   stays within its Google account. Color opens the account's event colours
   under the row, the calendar's own first ("Default"). Video call is "Join
   …" when the event has a link, else a chip that adds a Google Meet link
   when the event saves.
5. **Guests** (see "Guests"): each name and what they answered, and a row
   that adds one by email.
6. **Notes.** Last, in a card that takes the height the page has left
   (`FormNotes`): two lines tall on a page longer than the screen, until
   notes grow it.

A new section (an alert, say) goes before the notes.

Numbers are steppers and choices are native menus, so a value that can't be
saved can't be entered.

### An occurrence's repeat

An occurrence carries no rule of its own; the rule is its series', which can
load after the page opens. Until it has, the Repeat row shows what is known
in words and a "Loading…" chip, and the repeat can't be changed (a change
would be made to a rule that may be old). If the load fails, the row says
"The repeat didn't load." (or "didn't refresh.") with a "Try again" chip.
The rest of the form works meanwhile.

### Events that can't be changed

Locked, Gmail and birthday events, and those on a calendar the user can only
view, open as details instead of a form: the title as the heading with the
time and the repeat in words under it (`FormHeading`), then the calendar, a
Join chip, the place (opens Maps), the notes, the guests, and why it can't
be edited. The bar has the system's back button only. An invitation among them still has Going?, above the notes: an answer is the
guest's own to change.

## Invitations

An invitation is an event someone else organises that the user is a guest of
(`isInvitation`: the user is among `attendees`, and `organizer.self` is
false).

- **Going?** has Yes, Maybe and No, the current answer lit, and "Invited by
  …" under the card. A tap saves at once, without ✓: the chip lights, the
  event's block changes, and a failed save puts both back and shows the
  app's error alert ("Couldn't save your answer to the invitation.").
- An occurrence of a repeating invitation asks first, in the save's alert
  (`askScope`): Only this occurrence, or Entire series. There is no "this
  and following": Google has no such answer.
- The answer is its own write, `events.respond`. The server reads the event
  again and sends it back to Google with only the user's `responseStatus`
  changed, so an old copy on the phone can't undo what the organiser changed
  meanwhile; for Entire series it does this to the series' master. It sends
  `sendUpdates: "all"`, so Google tells the organiser as its own apps do.
- The page's draft takes the answer too, so a ✓ after it doesn't send the
  old one.
- On the calendar, an invitation that isn't a plain Yes is hollow, in its
  colour's outline: unanswered with a solid outline, Maybe with a dashed
  one, and No faint, with its title struck through and no colour bar
  (`useEventSurface` in `calendar-blocks.tsx`). The agenda and the month
  strike through and fade a declined one.

## Guests

- On an event the user can change, the Guests card lists each person (rooms
  are left out), with the address under a name and what they answered:
  Organizer, Going, Maybe, Not going or Invited. A long name wraps to a
  second line and a long address is cut in its middle, so the name and the
  domain both stay. A new event has the card too, with only the row that
  adds.
- **Add a guest by email**: the email keyboard, with no capitals or
  autocorrect. Add (and Return) is off until what's typed is a whole address
  that isn't on the list (`newGuestEmail`), so a bad address can't be added.
  Return keeps the keyboard for the next address, and the form scrolls to
  keep the row above the keyboard as the list grows (`useFormReveal`).
- **Remove**: swipe a guest left for Remove; VoiceOver has it as the row's
  delete action. The organiser has none.
- An invitation's guests are read-only: they are its organiser's to change.
- A save that added or removed someone asks "Send invitations?" first: Send
  (`sendUpdates: "all"`), Don't send (`"none"`), or Cancel, which goes back
  to the editor. A save that changed no one doesn't ask and sends no
  `sendUpdates`, which Google takes as "none".
- A save for a whole series sends the guests only when they changed, like
  its other fields; the server keeps the series' own otherwise.
- The web app has no guests UI. Its saves send an event's guests back as
  they were, or leave them out of a series save, so neither drops them
  (tests in `drop-handlers.test.ts` and `packages/google-cal/client.test.ts`).

## Typing a whole event

A new event's title is read as it's typed, by the model that reads a new
task's ([mobile.md](./mobile.md#task-parser)): "Lunch with Ana Friday 1pm
45m" sets Starts to Friday at 1:00 PM and Ends to 1:45 PM, and the event
saves as "Lunch with Ana". "Standup every weekday 9am 15m" also sets Repeat
to weekly on Monday to Friday.

- **The day, the start time, the length and a repeat are read**, because
  those are the fields an event has for what the model reads. A day alone
  keeps the time the page opened with, and a time alone keeps the length.
  Tags, a due date and notes stay in the title as words: "Review Thursday
  2pm #work" saves as "Review #work" (`titleWithout` in
  `packages/task-parser/src/fields.ts`).
- **A repeat becomes the event's rule** (`repeatRule` in `event-reading.ts`):
  daily, weekly on the days named, monthly on a day, or yearly, every so
  many, ending after a number of times or on a date ("until Jan 31"). The
  Repeat rows show it and can change it, and the line under the title says
  it in words. A day that is the start's own isn't written into the rule,
  as the rows leave it out, so moving the start moves the series.
- **A repeat counts from the day the page opened on**, not from today,
  unless the title gives it a start ("starting tomorrow"): "every 2 weeks"
  typed in Thursday's slot repeats on Thursdays from that one, and "every
  Monday" starts on the Monday after it.
- **A repeat the model can't resolve stays in the title**: "Book club first
  Monday of every month" keeps its words and Repeat stays "Never". Starts
  still moves to that first Monday, where the Repeat rows offer "The 1st
  Mon".
- **The title field keeps what was typed.** A line under it, "Saves as …",
  gives the title that will be saved when it differs (`FormTitleReading`,
  which the new-task page shows too).
- **A title that would be empty isn't read.** The model takes "Lunch" alone
  as a time, noon. It is the title instead, and the event keeps the time of
  the slot that was tapped. The same goes for "Lunch Friday at 1", which
  the model reads as all time; "Lunch with Ana Friday at 1" is read.
- **A field set by hand stays.** `useEventEditor` keeps only the user's own
  changes (`EventEdits`) and lays them over the reading, as `useTaskEditor`
  does. An end time set by hand stays when "45m" is typed after it.
- **✓ before the model has loaded** waits for the reading, then saves. The
  page has already closed.
- **Editing an existing event reads nothing** and doesn't load the model
  (`EventEditor` and `NewEventEditor` in `event-editor.tsx`).

## Closing and saving

- **✓** saves and closes at once. Writes are optimistic; a failed write rolls
  back and shows the app's error alert, which says what didn't happen
  ("Couldn't save your changes to the event."). It is off until the event has
  a title and something has changed.
- **Back** leaves. With unsaved changes it asks "Discard changes?" first, and
  the swipe back is off. With none, the swipe leaves too. Back is iOS's own
  button until there is something to lose, and only then the page's own
  (they look the same): iOS starts the slide back at the touch, where a
  button handled in JavaScript started it two or three frames later.
- **••• → Delete event** asks first, with the scope for a repeating event.
- A save that changed who is invited asks whether to email the guests first
  (see "Guests"), before any question about a repeating event's scope.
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
  with Event, Task and Existing (a task there already) beside it, placed where it covers no
  block ([mobile.md](./mobile.md) has the rule). Event opens the composer
  with the slot's time as its When chip, on the first writable visible
  calendar; with none, it is dimmed and a tap on it says why. Task opens
  `/task/new?startDate=…&startTime=…`, pushing the route in the press
  handler, so the page starts sliding in at once, and the outline fades out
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
  workout's block, a page: its name as the heading with when it was, then
  strain, calories and the rest of what its app recorded, the time in each
  heart rate zone, and which app it came from. Read-only.
- **All-day events.** A day with more all-day events than fit shows "+N
  more", a native menu that lists every all-day event of that day; picking
  one opens it.

Calendars is short, so it uses `useShortSheetScreenOptions`: a form sheet as
tall as its content, with a grabber, which one fling down closes. A list
longer than 85% of the screen scrolls inside a sheet of that height. A
workout with heart rate zones is longer than that, which is why it is a
page.

## Quick QA checklist

- + opens the composer with the card and the keyboard rising together, in
  the day views, Agenda and Month. "Lunch with Sam tomorrow 1pm for 1h"
  shows "Tue, … · 1 – 2 PM" and the calendar; Add saves it there, closes
  the composer and shows that day. The expand button opens the page with
  it all filled in, the keyboard going down as it slides in.
- An empty slot shows the outline with Event and Task above it; Event opens
  the composer with the slot's time as a chip, Task the page with it.
  A scroll, a swipe, another tab or a tap elsewhere removes it.
- "Lunch with Ana Friday 1pm 45m" in a new event sets Starts and Ends and
  saves as "Lunch with Ana"; an end time set by hand stays.
- "Yoga every Tue and Thu 6pm" sets Repeat to Weekly on Tuesday and
  Thursday, says so under the title, and saves as "Yoga".
- Each picker opens in its row and closes when another opens.
- Open Ends' date: the days before the start are dimmed and can't be
  tapped, and neither a swipe nor ‹ goes to an earlier month.
- An invitation shows Going?; a tap lights the answer and changes the
  event's block without ✓. A repeating one asks "Only this occurrence" or
  "Entire series".
- "name@example" can't be added as a guest; "name@example.com" can, and the
  row stays above the keyboard. A swipe left on a guest removes them. ✓ then
  asks "Send invitations?".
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
- With changes, the swipe back does nothing and Back asks; without, the swipe
  leaves. ✓ is off until something changes.
- An occurrence opened before its series loads shows "Loading…" on Repeat
  and still saves its other fields.
- Alert shows the calendar's default for an event that uses it; another
  choice saves, and reads the same in Google Calendar and on reopening.
- A birthday or view-only event opens as details with the reason at the end.
- The Calendar menu shows colour dots and, for an existing event, the same
  account's calendars only.
- The Calendars submenu shows and hides calendars at once.
