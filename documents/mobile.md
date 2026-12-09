# Mobile app (Expo / React Native)

## Screens

`apps/native` has three tabs:

- **Tasks tab**
  - Inbox, Today, Upcoming, and one list per tag, picked from a row of chips
    under the title.
  - Create / edit / delete tasks. A task can hold a checklist; its row shows
    how much is ticked ("2/5").
  - Mark done / mark todo with the row's circle or a swipe right; a
    completion can be undone from a notice above the tab bar.
  - Swipe a row left for "Today" (or "Tomorrow") and Delete; hold it for the
    full menu.
  - Put the Inbox, or a day's Unplanned tasks, in order: hold a row for a
    moment, then drag it.
  - Search every task: the header's magnifying glass opens the search field.
  - Select several tasks and schedule, tag, complete or delete them
    together: "Select" in the header's ⋯ menu or in a row's long-press menu.
  - Uses the existing `tasks.*` oRPC endpoints.

- **Calendar tab**
  - 1–3 day time grid. Swipe sideways to page through the days.
  - Native header: the months in view as the title, then search, a ⋯ menu
    and +, the same three buttons in the same order as on Tasks. The menu
    has the view (1, 2 or 3 days, Agenda or Month), "Go to date…", which
    opens a month of days in a small sheet, and "Calendars", a submenu
    that shows and hides calendars.
    The title is at the bar's left, as on Tasks and Settings, and is the
    same size whatever it says: days across two months are "Nov – Dec
    2026", and across a new year "Dec – Jan 2027".
  - Today is a round glass button in the tab bar's row, to the bar's
    right, where iOS puts a search button beside a tab bar. It is on
    screen only while today is out of view: another page of days, another
    month, or an agenda scrolled past today's rows. It shows today's date
    in a calendar (the `6.calendar` symbol), and a chevron on the side
    today is on says which way the calendar will go: left or right of the
    date for a page of days, over or under it in the agenda. It fades and
    grows in over 180 ms and out over 120 ms, and is hidden while a block
    is held or the Event / Task chooser is on a slot
    (`components/calendar/today-button.tsx`).
    - It was a pill that said "Today", centred just over the tab bar. As a
      second layer over the calendar it sat on the titles of the blocks
      and agenda rows under it. In the bar's row it covers nothing the
      bar's row doesn't, and it stays where it is when the agenda's scroll
      shrinks the tab bar to one button at the left.
    - The button is 48pt, and smaller on a phone with less room beside the
      tab bar: it keeps 6pt from the bar and from the screen's edge (46pt
      on a 390pt phone, with the same symbols).
    - Today was a header button. A fourth button there made iOS fold the +
      into a menu on a 402pt phone, and search needs the room.
    - A tap on the Calendar tab while the calendar is showing goes to
      today too, as a tab's second tap goes to the top of a list.
  - + opens the event composer, a card on the keyboard, for a new event at
    the next half hour, in every view: on today when today is on screen,
    otherwise on the first day shown (in the agenda, the day of the first
    row on screen); see
    [mobile-event-editor.md](./mobile-event-editor.md#the-composer). When no event can be made (no Google
    calendar that can be written to is shown), it opens the action sheet
    that says why and offers a task. It has no long-press menu for a task:
    a native bar button has either an action or a menu.
  - Agenda: the days from today on as one list. Each day has a heading
    ("Today", "Tomorrow", then "Fri, Dec 4"), which stays at the top while
    its items scroll, then its all-day events and its tasks with a day and
    no time ("All day"), and its events, tasks and workouts in time order. A row has its start and end times on the left,
    its calendar's colour bar, its title, and its place or its tags and due
    date. A task has its done circle in place of the bar. A tap on a row
    opens what its block opens on the grid.
    - Days in a row with nothing on them are one line ("Dec 13 – Dec 31,
      Nothing planned"). Today and the day the list started at always have
      their own heading.
    - It lists 30 days, and 30 more each time its end is near; "Show later
      days" under the list does the same when those days were empty.
    - A pull past the top lists the 30 days before, as well as reading
      everything again, and the list stays where it was: the earlier days
      are above, a scroll away. The list keeps its place by the row at its
      top (`maintainVisibleContentPosition`), so that row has to stay the
      same row: a run of empty days is keyed by its last day, and earlier
      empty days join it.
      - The headings stick with the agenda's own `StickyHeading`, which
        works a heading's place out from the list's scroll offset on the UI
        thread. React Native's sticky header can leave a heading drawn
        where it was before the rows above it changed, until the next
        scroll.
    - Today scrolls back to the top. With earlier days listed, it drops
      them and the list is at today again, without a slide. "Go to date…"
      (and a link to a day) starts the list at that day instead, past days
      too.
    - Another start shows its days in the same list, scrolled to the top.
      A list given a new `key` takes the old one's place, and in React
      Native 0.88 pull-to-refresh then stops firing on it.
    - The view is kept until the app is closed. Choosing Agenda starts it at
      today, and the grid then shows the agenda's first day.
    - Not built: swipe actions on a row, and a now line. The header's +
      is how the agenda creates.
  - Month: one month as a grid, six weeks from Sunday, filling the screen
    down to the tab bar. Today's number is in a filled circle, and the days
    of the months before and after are dimmed.
    - A day shows up to three lines of bars, one for each event and
      scheduled task, in its calendar's or tag's colour, with its title
      cut with an ellipsis where it doesn't fit. "+2" under them counts
      the rest. A done task's bar is faded and struck through. Workouts
      and sleep are not shown.
    - An event or task on several days is one bar across them, on the same
      line each day, so the bars under it line up. One that runs past the
      week's end goes on at the start of the next row, with its title
      again. A bar has its colour as an edge and round corners where the
      item begins, and a square end where it runs on. Lines fill from the
      top: what starts first and runs longest first, then all-day events,
      then by start time.
    - A tap on a day picks it, as in Apple Calendar's list mode. The day
      is marked as the finger lifts (or after a tenth of a second of
      holding, so a swipe that starts on it doesn't mark it), and its
      events, tasks and workouts are listed under the grid as the agenda
      lists them. The grid gives up the height: its six weeks stay, each
      40pt tall, and a day shows up to three dots in its items' colours
      where its bars were. The list's heading is the day ("Today Sun,
      Dec 6", "Wed, Mar 10") with a + that offers a new event or task on
      it. A row opens its editor, and a task's circle marks it done. A day
      with nothing on it says "Nothing planned".
    - A tap on the picked day, or on the list's heading, opens the day in
      the day view last used (1, 2 or 3 days): the month fades out while
      it grows about that day, with the day view under it.
    - A drag down on the list's heading closes the list under the finger,
      the weeks growing back as it goes; so does a pull past the list's
      top. The whole grid with its bars is then back, and a tap on a day
      lists it again.
    - The list is open on today when the Month view opens on this month,
      and on the day Today or "Go to date…" goes to. The header's + makes
      its event on the picked day.
    - A swipe sideways moves to the next or previous month and follows the
      finger. It closes the list: another month has the whole grid.
      Choosing a day view in the menu shows the day the calendar is on:
      the picked day, or the 1st of a month swiped to (today in this
      month).
    - The view is kept until the app is closed, as the day count is.
    - Not built: pull to refresh, a sliding Today, and the region's first
      day of the week (Hermes has no `Intl.Locale`, so weeks start on
      Sunday).
  - Search events, from the header's magnifying glass: the calendar fades
    to the search, with the field and its ✕ in the header in place of the
    title and buttons, and the keyboard rising as it does. It finds the events on the shown calendars
    whose title, place or notes contain the text, from 12 months before
    this month to 12 months after.
    - The results are the Agenda's rows under the day each event starts
      on: what is to come or under way first, soonest first, then
      "Earlier" and what is over, the latest first. A repeating event has
      a row for each time it happens. A row opens its event.
    - A row shows why it was found: the typed text is tinted where it is
      in the title or the place (`MatchText`, as in task search). When the title doesn't
      have it, the row has the line that does (`foundBy` in
      `event-search.ts`): the place, also where a video call's name
      stands in for it, or else the notes. That line starts a few words
      before the text, so the text is in sight where the row cuts it. The
      server looks for the typed text as a whole, so two words find only
      events with those two words together.
    - Results come as the text is typed. The last results stay until the
      next arrive. A search that finds nothing shows the Tasks tab's "No
      results".
    - A search that fails says why under the field, with "Try again", and
      leaves the last results below it.
    - The field's ✕ goes back to the calendar.
    - Not built: tasks in the results (the Tasks tab searches those) and
      events outside those two years.
  - Shows:
    - **Scheduled tasks** (tasks with `startDate` + `startTime`). A task
      with a day and no time is a bar in the all-day row on that day,
      after the day's events, with its done checkbox (`AllDayTaskBlock` in
      `calendar-blocks.tsx`), and an "All day" row in the agenda and a bar
      in the month.
    - **Google Calendar timed events.** All-day events are in a row above
      the grid. One over several days is one bar across the days it covers
      on the page, with its title once. A bar that goes on past the page
      runs to the page's edge with a square end, and the part of one that
      began on an earlier page has no colour bar at its start. Two rows of
      bars show; a day with more has "+N more" under them, which lists
      every all-day event that day. VoiceOver reads it as "3 more all-day
      events".
    - **Invitations** the user hasn't said Yes to are hollow, in their
      colour's outline: dashed for Maybe, and faint with the title struck
      through for No (mobile-event-editor.md, "Invitations"). The agenda
      and the month strike through and fade a declined one.
    - **Workouts and sleep** from a connected plugin (WHOOP, Apple Health),
      as on the web. A workout is a block. A sleep is a violet band behind
      the day's blocks (`SleepBand` in `day-column.tsx`), which takes no
      touches: a night's sleep is on both of its days and labelled
      ("6h 58m asleep", with its times in a column 208pt or wider) on the
      longer part, and a nap is always labelled.
    - **The day's numbers.** A day header shows recovery, strain, the sleep
      score and calories. A tap on a header that has numbers opens all of
      them in a sheet as tall as its rows (`day-numbers.tsx`,
      `/day-numbers?date=2026-12-02`), in the web's three groups: the body,
      energy and steps, then what was eaten. Calories eaten, protein,
      carbs and fat show the day's target after the number where the day
      has one ("3,180 / 3,400", "151 / 160g"), as the web does. The header
      itself has room for both calorie counts in a 1-day or 2-day column;
      a 3-day column shows calories burned only, and the sheet has the
      rest. VoiceOver reads them all from
      the header's label, and its double-tap still creates on that day.
      The agenda shows neither the band nor the numbers.
      Recovery, strain and the sleep score are a second line under the
      date. The header row has that line's height only while a day in view
      has one of them, so a page of days with no numbers is 16pt shorter.
      The date stays at the top of the row either way.
  - Calendar visibility picker (per-account calendars, persisted).
  - A tap on an empty slot outlines the new block there, with "Event",
    "Task" and "Existing" in a bar beside it, each with its icon. The bar never covers a block
    (`slot-placement.ts`). It goes above the slot, or below it, wherever it
    is in view and covers nothing. When the bar with its words in a row
    (296pt) would cover a block of the day beside the slot's, the three
    are a column as wide as the slot's own day, each word at 13pt beside
    its icon: a word under its icon was cut short in a day's width, and
    three icons alone didn't say what they did. When the slot's own day
    has a block both above and below, the column goes above the slot all
    the same and covers that block until the next touch. The bar and the
    outline keep 16pt from the screen's edge. It grows out of the slot over 130 ms and fades over
    100 ms when a touch elsewhere dismisses it. The half that is touched
    lights up at once and stays lit while the page slides over it.
    When no event can be made, "Event" is dimmed and a tap on it says why.
  - "Existing" schedules a task there already. It pushes "Schedule a task"
    (`schedule-task.tsx`) on the calendar's stack, a full page with a
    native search field: the slot's day and time, then every task still to
    do that has no start time (`slot-tasks.ts`), under "Overdue and today"
    (dated or due today or before, the longest waiting first), "Inbox" (no
    date, the last changed first) and "Later". A row shows the title,
    length, due date and tags. A tap gives the task the slot's day and
    time, keeping its length, and goes back to the calendar, where the
    block is drawn at once; a failed save takes it away again and shows the
    error alert. A repeating task asks first whether to move this one or
    more, as its drag on the calendar does. Back changes nothing. Typed
    text lists the matching tasks without headings. With no such task the
    page says so.
    - The bar with three words in a row is 296pt of the 384pt the days
      have on an iPhone 17 Pro Max, so with three days in view it would
      cover a block of a neighbouring day nearly always. The narrow bar is
      what shows then, and it has the words too.
    - It is a page and not a sheet: a scrolling list in a sheet takes the
      swipe that should close the sheet.
  - Create / edit / delete **Google Calendar** events.
  - Create scheduled tasks directly from the calendar tab.
  - Tap-to-edit scheduled tasks (basic edit/delete from calendar).
  - Hold a scheduled task or a timed event, then drag it to a new time or
    another visible day, or up into the all-day row (`block-drag.ts`,
    `useCarryGesture` in `carry.ts`). It snaps to 15 minutes and shows the
    new time while it moves, and the grid's own scroll and swipe stop
    while a finger is on it. The drop saves at once: the block stays where
    it was dropped until the saved one is drawn there, and a failed save
    puts it back and shows the error alert.
    - A lifted block looks picked up: its card is 2% larger with a soft
      shadow, over the other blocks, eased in over 120 ms and back when it
      is put down, with no bounce (`LiftedCard` in `calendar-blocks.tsx`, a
      Reanimated CSS transition). The card is inside the block, so a
      drag's 15-minute steps stay immediate. With Reduce Motion on it
      keeps the shadow and not the growing. The shadow is black and
      can't be seen on the dark page, so in dark mode the card also has a
      1pt rim in the text colour at 60% (an outline, which takes no room).
    - One drag session on the UI thread follows the finger
      (`drag-session.ts`): the block's steps, the grid's scroll and the page
      turns are worklets, and the JS thread hears of each step only for the
      tag's text and the tick. The calendar has one session, whose
      animated styles place the carry layer's block and the block whose
      handle is dragged, so the other blocks cost nothing. `blockDraggingAtom` there says a drag is on, for what gets
      out of its way.
    - Held within 64pt of the grid's top or bottom edge on screen (the
      bottom is the tab bar's top), a block or a handle scrolls the grid:
      90pt a second where the zone starts, rising with the square of the
      depth to 600pt a second at the edge and past it
      (`edgeScrollSpeed` in `block-drag.ts`). The block's time keeps
      following the finger, and what is dragged stays in view: a moved
      block's top 30pt, or the dragged edge. The grid's content ends a tab
      bar's height below 12 AM, so the day's last hour can be reached.
    - A moved block held within 24pt of the days' left or right edge pages
      to the days before or after: after 500 ms, then every 900 ms while it
      stays. The block stays in the finger's column while the days slide
      under it, and its own day stays drawn however far the drag pages
      (`kept` in `stripSlots`), since the block is drawn in that day's
      column. Letting go drops it on the day shown; a release while a page
      is still turning waits for it to land. A handle doesn't page.
    - A block taken near an edge and held still does neither: the grid
      scrolls and the page turns only once the finger has moved 12pt
      toward that edge from where it took the block (`isHeadedTo`).
    - A recurring task asks "Only this occurrence" or "This and following"
      on drop. A repeating event asks the event editor's question for a new
      time (`event-drag.ts`; see mobile-event-editor.md). The block waits
      as it was while the question is up.
    - An event that can't be edited (locked, from Gmail, a birthday, or on a
      calendar the user can only view) can't be picked up. Workouts can't
      either.
  - Hold a block and let go without moving it, and it stays lifted: it
    shows its time in a tag and a handle on its top and bottom edges.
    Dragging the bottom handle changes the end and the top handle the
    start, the other edge staying where it is, in 15-minute steps, never to
    less than 15 minutes or outside the day, with the same tag, ticks, save
    and questions as a move (`snapBlockResize` in `block-drag.ts`). A task
    saves its new length for a dragged end (so "This and following" keeps
    each later start) and its start with it for a dragged start; an event
    saves its new times. A touch anywhere else puts the block down, and
    that tap doesn't also open the slot chooser. The calendar screen holds
    which block is lifted (`lifted` in `calendar.tsx`), so only one is.
    - A handle is on the day its edge is: an overnight item's top handle is
      on its first day and its bottom handle on its second.
    - A touch on a handle is on the block too. The session gives the
      finger to whichever took it first, so a slow drag of a handle isn't
      taken over by the hold that moves the block.
  - Hold an all-day bar (an event, or a task with no time), then drag it
    to another day, or down into the hours. It moves on the same drag
    session as a timed block, with the same lifted look, ticks, edge
    paging, save and question for a repeating event. An event over several
    days keeps its length: the bar moves by the day the finger took it on.
    The whole page the bar was on stays drawn while the drag pages away
    from it.
    - While something carried is over the row, the row's other bars fade
      back to 35%. The carried bar is drawn in the row's first lane, over
      the bars there, and at full strength the end of a longer bar under it
      read as part of it ("Mom's birthday" followed by the "co" of "Trip to
      San Francisco"). Not built: carrying the bar in the lane it would
      land in. The lanes are laid out again when the item is saved, and
      other bars can change lanes then, so a preview would have to lay the
      whole row out on every step of the drag.
  - What a finger carries by its body is one thing that can be over the
    hours or the all-day row (`carry.ts`): the hold hides the block or bar
    and the carry layer (`carry-layer.tsx`), over both areas, draws it
    until the drop, and after a drop somewhere new until its save draws
    it. The row and the grid each clip what they draw, so neither could
    draw it crossing. Over the hours it is the block it would be, with its
    new time in the tag; over the row (above the top of the hours, and a
    finger already there stays until 6pt into them) it is the bar it would
    be, across the days it would cover, with "All day" in the tag. It
    changes shape between the two in 150 ms (at once with Reduce Motion),
    with a light impact as it crosses; each 15-minute or day step ticks.
    - Into the row, a timed event becomes all-day over the days it was on
      (one ending at midnight isn't on the next day), moved by the days the
      finger moved, and a task keeps the day under the finger and loses its
      time (`drop-saves.ts`).
    - Into the hours, a bar starts at the 15-minute slot under the finger,
      on the day under it, so the finger is in its first quarter hour. An
      event is an hour long: Google keeps no time for an all-day event, so
      there is no earlier length to go back to. A task keeps its length.
      An all-day event over several days becomes one hour on the day it is
      dropped on.
    - An event changes between timed and all-day with the times the event
      editor's "All day" switch sends: dates, the end exclusive, or
      instants in the event's own zone. Its guests and the user's reply
      aren't sent apart from the event, so they stay as they were.
    - Carried back to where it started, in the same area, it saves nothing.
    - The grid scrolls under a former bar held near its bottom or top edge
      and the page turns at a side, as for a block. Above the hours nothing
      scrolls.
    - A drop is told to the screen's latest save function, not the one of
      the moment the hold began, so a repeating event's series, which
      loads while it is held, is there for the question.
  - Pinch the time grid to change how tall an hour is, from 40 to 120
    points (60 to start with), around the hour under the fingers. The height
    is kept until the app is closed (`mobileHourHeightAtom`, not saved).

- **Settings tab**
  - A short grouped list. Each row opens its own page and shows its current
    state on the right.
  - Account: name, email, and Sign out.
  - Appearance: Light / Dark / System.
  - Notifications: task reminders and how long before a task's start they
    come, and event alerts. Both start off.
  - Connections: a page per plugin (Google Calendar, WHOOP, Apple Health)
    to link, reconnect, and unlink accounts.
  - AI agents: the MCP connector URL and the apps connected through it.

## Architecture

- **Expo SDK 58** with React Native 0.88.1 and the New Architecture.
- **Online-first**: no SQLite/offline sync yet; everything goes through `/api/rpc`.
- **Auth**: Better Auth Expo plugin + cookie header injection + client-side
  last-login-method tracking via Expo storage.
  - Native oRPC requests must manually attach the Better Auth cookie from
    SecureStore **and** use `credentials: "omit"` so iOS/native cookie
    handling does not interfere with session resolution on `/api/rpc`.
  - Sessions last 60 days and slide forward at most once a day. Only
    `/get-session` extends them: the Expo client saves cookies from Better
    Auth responses but not from `/api/rpc`, so `/api/rpc` reads the session
    with `disableRefresh`. Otherwise an RPC call extends the session on the
    server while the app's saved cookie keeps its old expiry and the app
    signs out.
  - The app opens on the session saved on the phone while it checks that
    session with the server. When the check fails and no session is saved,
    the app shows "Couldn't check your sign-in" with **Try again**, not the
    sign-in screen. Better Auth also checks again when the app returns to the
    foreground or the network comes back.
  - A request the server answers with 401 is not retried. It checks the
    session, unless a check is already running, so a session that ended on
    the server signs the app out without waiting for the next foreground.
  - A network error while checking the session keeps the signed-in state;
    only a missing or expired session signs the app out.
- **Date/time inputs**: the editors use the native iOS pickers from
  `@expo/ui`, opened inside the form row (see "Forms").
- **Styling**: Uniwind + Tailwind CSS v4 + BNA UI components.
- **Theming**: see [mobile-theme.md](./mobile-theme.md) for tokens, fonts, switching, and persistence.
- **Sizing scale**: Uniwind default `rem` base (16px), with no NativeWind compatibility polyfill.
- **Navigation**: NativeTabs from `expo-router/native-tabs` for native iOS/Android tab bar.

## UI components

**Always check [BNA UI](https://ui.ahmedbna.com/docs/components) before hand-rolling UI components.**

The project uses BNA UI as its component library for utility-class-styled primitives and higher-level components.

### Adding a new component

1. Check if the component exists at https://ui.ahmedbna.com/docs/components
2. If available, add it via CLI:
   ```bash
   bunx bna-ui add <component-name> --bun -y
   ```
3. Adjust generated component APIs to match app conventions (`Icon as={...}`, shared `Text` variants, theme hooks).

### Existing UI components

Components live in `apps/native/components/ui/`:
- `button.tsx` - Primary button + icon/loading variants
- `checkbox.tsx` - Styled checkbox control
- `input.tsx` - Text input
- `text.tsx` / `icon.tsx` / `view.tsx` - Shared primitives
- `bottom-sheet.tsx`, `alert-dialog.tsx`, `radio.tsx` - Only the tag manager
  on the Tasks tab still uses these. New overlays are native: a route
  presented as a sheet, a native menu, or `Alert`.

## Implementation

### App structure / navigation

Uses **NativeTabs** for native iOS/Android tab bar experience:

```
app/
  _layout.tsx              <- Root layout with Stack + providers
  (tabs)/
    _layout.tsx            <- NativeTabs with SF Symbols
    (tasks)/
      _layout.tsx          <- Stack (for headers)
      index.tsx            <- Tasks screen (/)
      pick-date.tsx        <- A day for the selected tasks (/pick-date)
    (calendar)/
      _layout.tsx          <- Stack (for headers)
      calendar.tsx         <- Calendar screen (/calendar)
      go-to-date.tsx       <- Date picker sheet (/go-to-date)
      search.tsx           <- Event search (/search)
      day-numbers.tsx      <- A day's health numbers (/day-numbers?date=…)
    (settings)/
      _layout.tsx          <- Stack (for headers)
      settings/
        index.tsx          <- Settings list (/settings)
        account.tsx        <- Name, email, Sign out
        appearance.tsx     <- Light / Dark / System
        notifications.tsx  <- Task reminders and event alerts
        agents.tsx         <- AI agents
        connections/
          [plugin].tsx     <- One plugin's accounts
  task/
    new.tsx                <- New task page (/task/new)
    [id].tsx               <- Task page (/task/<id>)
  tag/
    new.tsx                <- New tag sheet (/tag/new)
    [id].tsx               <- Edit tag sheet (/tag/<id>)
  event.tsx                <- Event page (/event)
  workout/
    [id].tsx               <- A workout's details (/workout/<id>)
  +native-intent.ts        <- Decides whether a link from outside is followed
  +not-found.tsx
```

Each tab has an address of its own: Tasks is `/`, the calendar is
`/calendar`, and Settings and its pages are under `/settings`. Only one screen
may answer `/`. A group in parentheses adds nothing to the address, so when
all three tabs had an `index.tsx`, `/` matched all of them and a link to the
app (`kompose://`, or the dev client's launch link) opened the first in
alphabetical order, the calendar. The same addresses work as `kompose://`
links, for example `kompose://calendar` or `kompose://settings/appearance`.

A day has an address too: `/calendar?date=2026-12-02` (so
`kompose://calendar?date=2026-12-02`) opens the calendar on that day. The
screen takes the date before it paints, sets `currentDateAtom`, and clears the
parameter so the same link works again; a `date` that isn't `YYYY-MM-DD` is
ignored.

A task and an event each open as a page pushed on the root stack,
over the tabs, with `usePageScreenOptions` (`apps/native/lib/stack-options.ts`).
A route has an address, so the same page opens from a tap, from another tab,
or from a `kompose://` link, and it keeps its own state instead of the screen
underneath holding it. Not a sheet: one that tall takes the whole screen
without using it, and its swipe down fights the form's scroll.

- The bar has no title and no background. The page's heading is the first
  thing in its content, large, in the serif: the title field of a task or an
  event, written in place, or `FormHeading` on a page that only shows
  something (an event that can't be changed).
- Once anything has scrolled under the bar, the bar takes the page's colour
  down to the bottom of its buttons, with a hairline, and when the heading
  has scrolled out the bar shows the title in small type, as a large title
  does when it collapses. `ScrolledBar`
  (`apps/native/components/ui/scrolled-bar.tsx`) draws both from the scroll
  offset, so a page at its top, or sliding in, has a clear bar. Every page
  with a bar of no background has one: these pages, the Settings pages, the
  calendar's search and "Schedule a task". iOS's own edge effect is off for
  them (`scrollEdgeEffects` `top: "hidden"`): its soft fade left a title's
  words showing between the buttons and behind the clock, and its "hard"
  one draws a band on a page that hasn't scrolled, lighter than the page.
- Bar buttons are `Stack.Toolbar` items, in the tabs' glass: back at the left;
  at the right ✓ (Save or Add), and before it a ••• menu with what is done
  rarely, Delete among it. A page has no red button at its end. ✓ is filled
  (`variant="prominent"`) only while it can be pressed. With nothing to
  save it is plain glass like Back, its check in the secondary colour: a
  filled grey disc read as a button held down. The tag sheet's ✓ follows
  the same rule.
- Notes are last (`FormNotes`) and take the height the page has left, so a
  page with little on it ends in room to write, not in bare background.
  On a page longer than the screen the card is as tall as its text, two
  lines at least. The last card ends at the home indicator's strip: the
  page has no margin of its own under it, which was 16pt of nothing more.
- Leaving: the system's swipe back works from the left edge and, on iOS 26,
  from anywhere on the page. An editor with unsaved changes turns the swipe
  off (`gestureEnabled`) and its back button asks "Discard changes?" first;
  for that it draws its own back button, the same chevron. A new task or
  event with nothing typed just leaves. A page with nothing to lose keeps
  the system's back button. In the workspace a page is also left by
  opening another in the inspector, and an editor with unsaved changes asks
  then too (`useLeaveGuard`, `components/form/leave-guard.ts`); without it,
  a click on another block lost the edits. The event page keeps the event
  it opened on (`app/event.tsx`): whoever opens one sets the shared draft
  first, so a page kept with its changes showed the other event's title
  and dates.

A push and a sheet take the same time to appear. Recorded on the release
build (iPhone 18 Pro simulator, 30 fps, so a frame is 33 ms; counted from the
touch going down, where a tab switch reads 420 to 510 ms; the first of a
launch aside): an existing task answers at 595 to 600 ms as a page, where
its sheet took 570 to 600 ms; a new task at 565 to 570 ms (570 to 615 ms);
an event at 605 to 620 ms (570 to 605 ms); a new event at 590 to 620 ms
(600 to 630 ms). A page with no keyboard is at rest 20 to 40 ms sooner than
its sheet was.

The first editor of a launch has more to do than the ones after it: the
editors' code runs for the first time, and iOS builds its first text view,
text field and SwiftUI menu several times more slowly than the next.
`EditorWarmUp` (`apps/native/components/form/warm-up.tsx`, mounted beside the
stack in the root layout) does that work once the app is idle after launch:
it loads the editors' code and mounts one of each control, out of sight.
On pages that is worth a frame or two to the first New task of a launch
(635 to 660 ms with it, 675 to 775 ms without) and a frame at most to the
first task (600 to 650 ms, 665 to 690 ms) or new event (665 to 680 ms, 685
to 710 ms). Nothing is prepared in the stack, so the first page still
slides in. The file says what was tried and left out (the pickers and the
keyboard) and why.

Something small with little in it (a tag, a day's numbers, a
workout) is a sheet instead, with `useShortSheetScreenOptions`: a form sheet as tall
as its content (react-native-screens' `fitToContents` detent), with a grabber
and a native title bar holding ✕ on the left. iOS sizes it to the scroll
view's content, which starts under the title bar, so the screen spreads
`useShortSheetScrollProps()` onto its scroll view: padding for the title bar,
and a height limit of 85% of the screen, past which the sheet stops growing
and the list scrolls. Under the content iOS leaves the home indicator's
strip, and that is the bottom margin. iOS lifts the sheet over the keyboard,
so the tag sheet's name field stays in view; a drag puts the keyboard away
to reach what it covers. `fitToContents` can't be combined with the half and
full detents.

A workout (`app/workout/[id].tsx`) is laid out to fit one: when it was, its
length, and each number WHOOP gave as a tile, the number large over its
name, three to a row; then the time in each heart rate zone as a bar. A
workout with every number is about 580pt tall. As a page of one row per
number, a workout with two numbers was a heading, two rows and 65% of the
screen empty, and as a sheet of rows one with zones was taller than the
sheet's limit and scrolled.

Key files:
- `apps/native/app/(tabs)/_layout.tsx` - NativeTabs with SF Symbol icons
- `apps/native/app/_layout.tsx` - Root layout with QueryClient, StateProvider, and Better Auth session gating

### iPad workspace

The app is laid out by the window's width, never by the device. From 700 pt
(`WORKSPACE_MIN_WIDTH` in `lib/layout.ts`) it is a workspace laid out like the
web app; narrower windows (every iPhone, an iPad window narrowed in Split View
or Stage Manager) get the phone's tabs. The root layout swaps its navigator at
that width, which remounts the screens; the navigation state is kept, so a
task's, event's or workout's page open on one side is open on the other. The task and event pages keep their changes not yet saved with ✓ across
it too (`useStateAcrossLayouts`). On an iPad the phone's layout keeps the width
it was drawn at (`HeldWidth` in `app/_layout.tsx`): a window made full size
grows before the workspace is drawn in it, and meanwhile the phone's page stays
its width, at the right where the inspector will show it, rather than stretched. The workspace's first drawing
is kept light so iOS's resize fades into it rather than into that page: the
calendar's grid with its blocks, the sidebar without its list, and only the
page of days in view; the list comes the drawing after (`listDrawn` in
`WorkspaceContent`), and the pages around it 500 ms later (`useAfterWait`).
Drawn whole, the first drawing and the work after it took 300 to 400 ms, and
iOS faded into the phone's page, held there about 12 frames. Light, it is 2 or
3 frames in most takes, and the window's body is final 300 to 533 ms after it
starts to grow, 333 in the middle of ten takes (567 to 600 before; Apple's
Calendar 267, measured the same way). The blocks were held back too at first;
the grid then showed empty for 1 to 6 frames before they came, and drawn with
it they cost no time (333 ms either way in six takes each) and iOS still faded
into the workspace.

- **Sidebar and calendar.** The `Workspace` navigator
  (`components/workspace/workspace.tsx`) draws the Tasks tab as a 340 pt sidebar
  (308 pt in a window under 900 pt, so the days beside it keep ‹ and ›;
  narrower, down to 240 pt, where that leaves a week room beside it, 304 pt on
  a 13-inch iPad upright, as the web's sidebar is narrower at that width) beside
  the Calendar tab, with a 52 pt rail of lists at its left (`ListRail`:
  Inbox, Today, Upcoming, then one per tag, as on the web) in place of the
  phone's chips; the sidebar's title names the list, or "Search" while a
  search shows what it found. A rail icon's name shows beside it while it is
  held or under the pointer; the list shown has a card behind its icon (in
  dark mode the sidebar's accent, as the card is the sidebar's own colour
  there). Settings opens as a card over both. The sidebar is shown
  beside the calendar until hidden while the days chosen (a week, or fewer) still
  fit beside it, so turning a 13-inch iPad keeps it. A day the workspace
  draws is at least 120 pt (`MIN_DAY_SHOWN_PT`; the web's least is 138 px):
  on a 13-inch iPad upright that is five days beside the sidebar and the
  week with it hidden, six on an 11-inch iPad and five on an iPad mini
  upright. At 96 to 103 pt, two blocks at once read "Refa… / cale… / grid"
  and "1:1 with…". Where to draw the sidebar and the inspector still
  reckons with 96 pt days (`MIN_DAY_WIDTH_PT`). In a narrower window (an
  iPad Air or mini upright, a narrowed window) it is hidden until its button is
  pressed, then sits beside the days that fit, as on the web, so the week stays
  in view while planning from a list. Where fewer than four would fit (an iPad
  mini upright), it is drawn over the dimmed calendar, as iPadOS draws a
  sidebar over the content in a narrow window: beside three days it took half
  the mini's window, and the bar's Today, Search and + went into its menu.
  There it casts a shadow to its right; in dark mode, where a shadow barely
  shows, it is raised to the cards' lighter grey with a light ring. A window widened from the phone
  layout's Tasks tab starts with the sidebar shown wherever it fits, on the
  same list (`onTasksTabAtom`, kept by `RememberTasksTab`), so the list
  in use doesn't go. Shown or hidden with its button it
  slides in or out in 280 ms (`useSidebarOffset`), over a calendar already
  at its new width, easing in and out: easing out, most of the way went in
  the frames the calendar's layout took, and it was there in one; as the inspector takes its place or gives it back it
  slides with the calendar and the inspector (below), and as the window
  resizes it moves at once with the rest. `useWorkspacePane()` tells a screen which column it
  is in (`main`, `sidebar` or `card`; null on the phone), and `usePaneSize()`
  gives its column's size in place of the window's.
- **Inspector.** `InspectorStack` (`components/workspace/inspector.tsx`) draws
  the pages in `INSPECTED` in a 392 pt column at the right (360 pt in a window
  under 900 pt), beside the workspace rather than over it, with the phone's page
  as it is. The column is the sidebar's width, so where it takes the
  sidebar's place (an iPad on its side) the calendar keeps its width and isn't
  laid out again (at 400 pt it was laid out again 8 pt narrower, and the frame
  came 110 to 145 ms after the zero). There the column slides in from the
  right as the calendar and the sidebar slide over by its width, in 280 ms,
  and back as it closes. Opening, it goes in two steps: the column and its
  page are laid out off the window's right (100 to 170 ms), then everything
  takes its new place held where it was, and once that is drawn, all three
  slide from one drawing (`InspectorContent`, `useCalendarPlace`). A slide
  started in the drawing that moved things ran on the old places, and each
  view's new place showed a frame before its slide's first frame, so the
  three drifted apart; each is held at where its slide starts, with the end
  held after it (`animationFillMode: "both"`). Closing, the column slides out
  as it goes, the calendar once its new place is drawn, and the sidebar at
  once (waiting with the calendar, it came in two frames behind it and left a
  gap). Where the calendar's width changes (on its side, the sidebar hidden)
  only the column slides, and the calendar's new width comes first
  (`inspectorPlaceAtom`, `narrows`). Opening, the calendar is laid out narrower but
  drawn stretched to its old width, and eases to its own as the column
  slides in, its right edge on the column's (`useCalendarPlace`'s
  squeeze): drawn narrower at once, the week snapped in a frame and the
  column slid into the room left. Closing, the
  calendar is laid out wider under the column, which slides away after
  120 ms (`CLOSE_WAIT_MS`); slid away at once, the layout took its first
  100 ms and it was gone in one frame. Both slides start the frame after the
  calendar's change because only the page of days in view is laid out again
  then: the pages drawn ahead around it wait 500 ms (`NEIGHBOURS_WAIT_MS` in
  `day-strip.tsx`). Laid out with it, they took the UI thread through the
  slide, which then held frames or had to wait 100 to 250 ms. The other order, the column sliding over
  the calendar before it was laid out again, showed the days jump from seven
  to six once the slide had ended, and the bar's Search, ⋯ and + were under
  the column until then. The workspace keeps the window's width under the
  column until the slide ends, so the calendar isn't cut off at the column's
  edge. The sidebar can be shown again beside the inspector until that closes.
  Where beside the column the days would be narrower than beside the sidebar
  (120 pt), the column is drawn over the calendar instead, its edge marked as the sidebar's (a shadow, a light ring in dark mode), as
  the sidebar is on an iPad mini (`over`): upright with the sidebar hidden,
  and on an iPad mini. The calendar keeps its width and its days, and only
  the column slides. Drawn over, the column reaches from the line between
  two days to the right edge, never narrower than the sidebar
  (`inspectorOverWidth`): 418 pt on a 13-inch iPad upright and 413 pt on a
  mini, where at the sidebar's width it cut a day in two. Upright with the
  sidebar shown, the column takes the sidebar's place at its width. Narrowed instead, an upright week read "Flight / to /
  SFO", one word a line, and "Refa…". The calendar's Search, ⋯ and + are
  under the column while it is open; the menu bar and ⌘K have them.
  Upright, the sidebar the inspector takes the place of is hidden beside the
  calendar, not over it, so it slides with the other two as on its side. A
  page already open as the window crosses into the workspace's width is in
  its place at once, with the calendar and the sidebar, as the resize
  already moved everything (`InspectorMotionContext` is `still`).
- **Header.** The calendar's header has the sidebar button, Today, ‹ and ›
  (`useHeaderItems`), then the month, as on the web. A pane under 640 pt keeps
  ‹ and ›, shortens the month ("Dec 2026") and moves Today, Search and New
  Event into the bar's menu, so iOS doesn't fold the bar's buttons into one
  "•••". `TabTitle` drops the leading buttons where its pane is too narrow for
  them beside the title. A pane 800 pt or wider has a button named for the
  view shown ("Week", "5 Days", "Month") that lists the views, the one
  shown checked; narrower, they stay in the bar's menu, as on the phone.
  The floating Today pill is phone-only. In the
  phone's layout in an iPad window narrower than the screen, the title starts
  clear of the window's controls as they are when opened (a press or the
  pointer over them), as Apple's Calendar keeps its date clear of them, and
  the calendar's is the month alone ("Dec") so its three buttons still fit
  (`useHasWindowControls`). Above the
  hours, the corner names the time zone they are in ("EST"), as on the web;
  the phone's corner stays empty.
- **Header after a resize.** A workspace drawn as the window resizes (narrowed
  to a phone's width and widened again, or widened after the app opened
  narrower) draws its headers' titles and buttons only once the window's
  width has held still for 50 ms and the workspace has been drawn
  (`useButtonsSettled`, `SettledButtons`). Set during the resize, iOS folds
  them into one "•••" and keeps them folded; a title set at once was folded
  too, in a window opened at a phone's width and then made full size. The
  sidebar's other lists are drawn only after that: drawn first, they put
  the buttons off. Made full size from a phone's width, the workspace shows
  with its header empty for about 130 ms (400 before), and the header is
  done 630 to 700 ms after the window starts to grow (730 to 870 before).
- **Keyboard.** `modules/key-commands` is a local Expo module (a native view
  whose `UIKeyCommand`s show in the list a held ⌘ brings up). The shortcuts are
  in `components/workspace/shortcuts.tsx` and [hotkeys.md](./hotkeys.md). An
  app built before the module has no keyboard shortcuts and works otherwise. A
  key with no modifier is a text field's while one is typed in, unless its
  command says `typing` (the palette's arrows and Esc).
- **Command palette.** ⌘K, or the calendar header's Search, opens a card
  (`components/workspace/command-palette.tsx`) as the web's command bar: what
  is typed finds tasks, events (`useEventSearch`, a repeating one once), lists
  and the keyboard's commands, can be added as a new task (the composer with
  the text, as the `compose` link), or searched for in all events. Commands and
  lists whose names start with it come first, so Return runs the one typed. The
  new task and the search of all events are pinned below the list, so they stay
  above the on-screen keyboard. Its field is focused once the card has faded
  in (120 ms): focused as it was drawn, the first keyboard since launch held
  the first card back. With marks from an instrumented build, the card's
  layout came 190 to 660 ms after the press with JavaScript idle, and the
  first open responded 100 to 580 ms after a second; now 575 to 738 ms, as a
  second's 563 to 628. The first press of the calendar's › in a launch was
  never slow, so it wasn't the bar's buttons. The card sits an eighth of the way down the
  window and rises toward its top, with the keyboard, as far as the list
  needs for its full height. The list is cut at its last whole row; results
  that run on below it flash its scroll bar, and a thin fade at its foot
  shows more is there. Where the keyboard still leaves room for fewer than
  seven rows, tasks and events are cut to two each, so lists and commands
  stay in view. Tasks past the cut end in "Show All Tasks for …", the
  sidebar's search for what was typed (the Tasks tab's `search` param).
- **Pointer.** Rows, blocks and header buttons take the pointer's hover
  (`HOVER`); a sidebar row's menu opens from a secondary click as from a hold.
- **Row menu.** A sidebar row held until it lifts and let go where it was
  shows its menu beside the row, over the calendar, titled with the task,
  the row tinted while it is open, as a block's (`RowMenu` in `components/workspace/task-drag.tsx`): Open, Mark as Done, Do Today, Do
  Tomorrow, Move to Inbox, Select and Delete, the phone's long-press menu
  with Open first. In the workspace the hold picks the row up to drag, so the
  phone's long-press menu can't open there. A secondary click opens it too.
- **Block menu.** A block held until it lifts shows iOS's menu, with icons
  and Delete in a group of its own at the end (`BlockMenu` in
  `modules/key-commands`, a hidden button's menu shown with
  `performPrimaryAction`; iOS's edit menu before 17.4), titled with the
  block's name. It opens beside the lifted block, to its right where a
  menu fits, else to its left (`menuPlace`). Since iOS 26 a button's menu
  opens centred over the button, wherever in it it was asked to open, so
  the menu opens from a 1 pt strip placed beside the block. Where neither
  side has room (a day alone), it opens over the block, or above it where
  it doesn't fit below. A secondary click opens it at the pointer. Open,
  Duplicate, Resize and Delete on an event; Open, Mark as Done, Duplicate,
  Unschedule, Resize and Delete on a task. Resize is there for a block with
  an edge on that day. Duplicate makes a
  copy at the same time, as Apple's Calendar does, shown at once: an event's
  is a one-off with its title, notes, place, colour and alerts but no guests,
  so no one is invited; a birthday, focus time or out-of-office has none. A secondary click on a lifted block opens
  it too. It shows once the finger lets go of the lifted block. A tap outside
  closes it and puts the block down; Resize leaves it lifted with its
  handles, to change its start or end. Delete
  asks first, and asks which events for a
  repeating one, as the event page's Delete does.
- **Opening early or late in the day.** The grid opens at 7 AM; in the
  workspace, where today is shown and the now line is outside that window,
  it opens on it (`firstScrollTop`, `components/calendar/first-scroll.ts`).
  Before 7 AM the hour before now is at the top (6 AM at 6:38): with the now
  line a third of the way down, as later in the day, 2 to 6 AM took the top
  and the evening was cut off. Later in the day the now line is a third of
  the way down. A window that
  crosses the workspace's width keeps the hour at the top
  (`useCarriedAcrossLayouts`): maximized at 3 AM from the phone's 7 AM, the
  workspace opened at midnight.
- **A day alone.** In the workspace a tap on a day's header shows that day
  alone, and a tap on the lone day's header goes back to the days it was
  picked from (`useDayFocus`), as Apple's Calendar opens a day from its
  week: a busy day's side-by-side blocks read at the column's width. The
  lone day's header has a "‹ Week" pill (or "‹ 3 Days") at its left, so the
  way back shows. It names the days that were on screen, not the count
  chosen: an iPad mini upright shows five of a chosen week. VoiceOver's double-tap on a header does what a tap does,
  and creating an item there is an action of its own. A day with numbers
  (calories, recovery) keeps them as a button of their own in the header.
  On the phone a tap on the header opens the numbers, as before. The focus
  (`dayFocusAtom`) is held in memory, apart from the chosen day count, which
  is saved: kept in the count, a day left alone when the app closed opened
  alone next time, with no way back. A count chosen from the menu or a
  shortcut ends it, and so does a window narrowed to the phone's layout.
- **A block that starts inside another, in a wide day.** The shared layout
  draws it over the long block a few points in, so the long block's edge
  shows. Where the long block's lanes leave 120 pt beside them
  (`besideIndents`, `BESIDE_MIN_PT`), the later block sits beside them
  instead: on a day shown alone, "Standup" and "Deep work" covered all but
  8 pt of a 7 AM to 1:35 PM flight. A week's days are narrower than that,
  so they keep the indent, as the web does.
- **Drag and drop.** Tasks are dragged from the sidebar onto the calendar, and
  a task's block back onto the sidebar to take it off the calendar. Where the
  sidebar is hidden, a block carried to the calendar's left edge brings it out.
  See [dnd.md](./dnd.md#ipad-native-app).
- **Block text.** In the workspace, blocks narrower than a wide one show their
  times without AM/PM, so a week's blocks read alike, except a range across
  noon ("7:15 AM – 1:35 PM"), whose end drops out where it doesn't fit, so
  no dash is left alone on a line. In a day at least 120 pt wide, block text
  is 15% larger (`LargeBlockType`). A block with room for a title line and
  its time keeps a line for the time, as the web does: a task's title,
  narrower beside its checkbox, took every line, its time went where an
  event's showed, and an hour-long block's two-line title left no time. A
  narrow block (under 72 pt) writes its time under the title where its
  height leaves a line, its start always ("7:15"), its end beside it where
  that fits, or on a line of its own where the height leaves one more
  (`narrowTimeLineCount`); a six-hour flight in a 40 pt lane showed no time,
  then its start alone. A wider block whose "10 AM – 12 PM" wraps puts the
  end on a line of its own where its height leaves one (`useTimeLines`, told
  by the end's own layout), rather than showing "10 AM" alone. A narrow task
  block at least 45 minutes long keeps its checkbox, on a line above the
  title (60 before: a 45-minute task dropped beside a meeting had none). In
  a block under 64 pt, the web's narrowest (4rem), words stay whole and a
  first word too long for a line is cut ("Refac…"), as the web cuts it:
  hyphenated at about four letters a line it read "Refac- / tor / calen- /
  dar / grid" (`RUN_ON_MIN_PT`). Where such a block has room for more lines,
  each word takes a line of its own, cut where it is too long ("Refa… /
  cale… / grid", `WordLines`): cut to "Refa…" alone, the rest of the title
  didn't show on an iPad mini's two-hour block. There, too narrow for "7:15
  AM", a range across noon is "7:15a", "– 1:35p": "7:15", "– 1:35" read as
  an evening. Wider, where a
  title's first
  word is too long for a line, it runs on over the lines the block has, the
  word broken where a line ends, as Apple's Calendar does ("Quar- / terly
  review" rather than "Quart…"). A word may break only where English
  hyphenates it: a zero-width space at each such place (`breakable`), from
  Liang's patterns as TeX's (the `hyphen` package, en-us), so "Refac- / tor
  cal- / en- / dar". Left to itself iOS broke "Refactor" as "Refact / or"
  in a 35 pt lane, and iOS ignores soft hyphens; broken at any letter but
  near the ends, it read "Refa- / ctor", "cale- / ndar". Such a title is
  then drawn again on the lines iOS laid it out on, with a hyphen where a
  line ends inside a word (`hyphenated`), as the web hyphenates; it is laid
  out first a hyphen's width narrower, so each line has room for its
  hyphen. A word iOS still breaks elsewhere, having no place to break that
  fits ("Dentis / t"), is cut after a whole word instead ("Denti…",
  `leavesScrap`). A title whole
  words would cut to its first word is cut at a letter instead ("Call
  landl…", not "Call…"), so more of it reads. A group of side-by-side blocks
  one column short of fitting draws every column where each is at least
  24 pt, rather than a "+1" tile in place of a block that would show its
  start; two or more left out still make a "+N".
- **Hour height.** The grid's hours share out the pane's height, 7 AM to
  11 PM, between 60 and 90 pt (`fittedHourHeight`): an upright iPad shows the
  day in taller hours, not the small hours above it. A pinch sets the height
  until the app is closed; a turn of the iPad draws a new grid at the same
  hour, with its label as clear of the top as before (`rescaledScrollTop`).
- **Inspector labels.** A repeat's end is "End Repeat" in the inspector, as
  in Apple's Calendar, below the event's own "Ends"; the phone keeps
  "Ends".
- **All-day bars.** In the workspace a bar for an event that runs on from
  before the days shown, or past them, has a chevron at that end, so a bar
  cut off by the window's edge doesn't read as ending there.

Nothing in the workspace changes the phone layout: each change is gated on the
workspace or a pane, and the phone's screens are compared pixel for pixel
before and after.

### Links from the Home Screen widgets

The widgets' buttons open `kompose://` links that the Tasks screen reads from
its route params and then clears, so the same link works a second time:

| Link | Does |
|------|------|
| `kompose:///(tasks)?view=today` | Shows the Today list, closing a search |
| `kompose:///(tasks)?compose=task&tag=<id>&start=<instant>` | Opens the composer for a task today. `tag` and `start` are optional |
| `kompose:///(tasks)?compose=inbox` | Opens the composer for a task with no date |
| `kompose:///(tasks)?compose=<text>` | Opens the composer with that text typed, and no date. Any value but `task` and `inbox` is text |
| `kompose:///(calendar)?date=YYYY-MM-DD` | Shows that day on the calendar. `app/+native-intent.ts` sends it to `/calendar?date=…` |

- `newTaskFromLink` (`components/tasks/new-task-link.ts`) turns a link
  into what the composer opens with
  ([mobile-task-editor.md](./mobile-task-editor.md#the-composer)). Any app
  can open a `kompose://` link, so a
  `start` that isn't a moment and a `tag` that isn't one of the user's are left
  out. A widget draws its link ahead of time, so a `start` that has passed
  becomes the next quarter hour. A link with a `tag` waits for the tags to
  load.
- A link doesn't replace a task, tag or event that is being edited, and
  doesn't open a second editor over it. The router follows a link to a tab by
  closing everything over the tabs first, before the screen sees it, so the
  link has to be
  stopped earlier: `app/+native-intent.ts` drops a link that arrives while
  an editor is open (`components/tasks/open-editor.ts`), the calendar's
  `?date=` link too. A sheet or page with
  nothing to lose (a workout) closes and the link is
  followed.
- The Tasks screen reads the link in an effect, not a layout effect as the
  calendar does: the header re-renders in the same commit, and the search
  bar's ref is empty until that has finished.

### NativeTabs implementation

Uses `expo-router/native-tabs` for platform-native tab bars:
- iOS: Native UITabBar with SF Symbols, liquid glass on iOS 26+
- Android: Material 3 bottom navigation

The bar shows icons only. Each tab still has a `NativeTabs.Trigger.Label`,
marked `hidden`, because a hidden label is what VoiceOver reads for the tab.
Icons are SF Symbols, filled when selected, tinted with the theme's foreground
colour rather than the system blue. On iOS 26 the bar shrinks while a list
scrolls down (`minimizeBehavior="onScrollDown"`).

Each tab is wrapped in a Stack for native headers, and all three take their
`screenOptions` from `useTabStackOptions` (`apps/native/lib/stack-options.ts`):
titles in the app's serif, no bar background (a page that scrolls under the
bar draws it one, see `ScrolledBar` below), buttons in the text colour. Bar buttons are native items,
declared with `Stack.Toolbar`.

A tab's first screen has its title at the left of the bar and its buttons at
the right, in one row: "Tasks", "Settings", and on the calendar the months in
view. The title is `TabTitle` (`apps/native/components/tab-title.tsx`), a bar
item, not the native title: iOS centres a native title on a bar with no
buttons and left-aligns it on a bar with them, and a large title takes a row
of its own under the buttons.

- The title has no glass of its own, so these three screens have an opaque
  bar in the page's colour (`useTabRootScreenOptions`) and nothing scrolls
  behind it.
- A title too wide for the room beside the buttons shrinks to fit: left
  wider, iOS folds the buttons into a menu. No title is that wide at the
  default text size (the longest, "September 2026", is 157pt and a
  375pt phone has 175pt), so only a large system text size shrinks one.
- Pages and sheets opened from a tab keep the native centred title.

The tab bar shrinks only when the screen's scroll view is its first child, so
a screen returns its list first and its toolbar after it.

### Overlays

Nothing on the Calendar tab draws its own modal. An editor is a route
pushed as a page, a short list is a route presented as a sheet, a short
choice is a native menu (`MenuView` from
`@expo/ui`), and a question is a native `Alert` (`askScope` for which events
of a series). iOS owns the animation and the swipe that leaves each one.

The one choice the tab draws itself is on an empty slot (`slot-chooser.tsx`),
and it is not a modal: it sits on the grid with no backdrop. iOS runs an
action sheet's choice only after the sheet has closed, which left the
calendar bare for about 400 ms before the editor came.

A new event is typed in the event composer, a card on the keyboard over the
calendar that the screen keeps mounted, as Tasks keeps its own
([mobile-event-editor.md](./mobile-event-editor.md#the-composer)).

### Tasks implementation

- Layout: `apps/native/app/(tabs)/(tasks)/_layout.tsx`
- Screen: `apps/native/app/(tabs)/(tasks)/index.tsx`. The header's + opens
  the composer, a card on the keyboard that the screen keeps mounted
  ([mobile-task-editor.md](./mobile-task-editor.md#the-composer)). A new
  task belongs to the list on screen: no dates from Inbox, today's date
  from Today, tomorrow's from Upcoming, the tag from a tag's list.
- Upcoming is every task still to do that starts after today, under a
  heading per day ("Tomorrow", "Fri, Dec 4"), soonest first; in a day,
  tasks with no time come first and the rest follow by time. The rule is
  `upcomingSections` in `apps/native/components/tasks/upcoming-tasks.ts`.
  A task marked done leaves the list; there is no "Done" section. Each
  occurrence of a repeating task is a task of its own, on its own day.
- A chip and its rows change in the same frame. Building a screen of rows
  takes 100 to 200 ms, so every list's first rows are built ahead and a tap
  only changes which list shows (`TaskList` in the screen's file):
  - The screen is one scroll view: the chips, then every list. The lists
    that aren't showing are not displayed (`display: none`), so they take no
    room and no touches and VoiceOver skips them. One scroll view, and the
    screen's first child, because the tab bar follows that one; a scroll
    view per list was tried and the bar stopped shrinking.
  - A hidden list keeps its first 12 rows built (`FIRST_ROWS`), a
    screenful. A chip shows those in the frame it is tapped, and the list
    then draws up to 30 (`KEPT_ROWS`) in the next. The list showing builds
    30 more whenever its end comes within a screen of the bottom, and goes
    back to 12 when another list is picked. The chips scroll away with the
    rows, so a list is always picked from the top of the page: there is no
    place further down a list to come back to.
  - Hidden lists were first kept laid out and see-through, which swapped
    the rows a frame sooner (about 420 ms after the touch, against about
    460). But a sheet opened over the screen then started its slide about
    45 ms later (a task opened at 515 to 560 ms, against 450 to 530), so
    they are not displayed instead.
  - A hidden list's tasks and rows are deferred values: a change reaches
    the list showing first, and the hidden ones when React is idle. After
    launch the hidden lists are first built one at a time, each on an idle
    callback, so the first rows and the first touches don't wait for them.
  - Each list's box sets `collapsable={false}`. Without it React Native
    leaves the box out while it has no style, and showing a list moves every
    row to another parent, which takes a few frames.
  - Showing or hiding a list changes one prop of its rows' component
    (`TaskRows`), `isShown`, and `TaskRow` is memoized, so no row renders
    again then. The screen passes mutation functions, not mutation objects,
    which are new on every render. From the chip's handler to the end of
    React's commit a chip takes 7 to 13 ms.
  - That needs React Compiler to compile the screen, its lists and
    `useRowDrag`. It skips a whole component or hook that reads a ref
    while drawing (`drag.containerRef` read off a hook's result counts) or
    tests an optional chain in a comparison, and then every row gets new
    handlers and draws again: 40 to 50 ms a chip.
  - A chip acts when the finger lifts, so a drag that starts on a chip
    scrolls the row of chips and picks nothing. Its pressed state shows
    when the finger lands, which is why a recording shows the rows change
    100 to 130 ms after the chip dims: the recorder's tap keeps the finger
    down for 67 ms. After the lift, the touch takes 12 to 22 ms to reach
    JavaScript, React commits 8 to 15 ms later, and the rows are in the
    next frame (release build, iPhone 17e simulator).
  - React's `<Activity mode="hidden">` was tried first and not kept: it
    showed the chip and the rows together but 50 to 150 ms later than the
    chip changes without it, because showing an Activity lays its views out
    again and restarts its effects.
  - The rows aren't faded in: a fade was tried and read as a blink.
- Row: `apps/native/components/tasks/task-row.tsx`. The row is a router
  `Link`, which gives it the native long-press menu (`Link.Menu`), inside a
  gesture-handler `ReanimatedSwipeable`. Swiping right marks it done at
  once; swiping left shows buttons. A repeating task has no "move to a day"
  action, because that change needs a scope, which the editor asks for.
  The swipe buttons are hidden from VoiceOver; the menu has the same actions.
- Swipe buttons are round, 36pt, with a label under each, on the page's own
  background. All three are filled: Done and the day in the text colour,
  Delete in red. A pale day button beside the red one read as switched off.
  Each grows in as the row uncovers it. "Done" is whole exactly
  where letting go marks the task (the row follows the finger 1:1, and the
  point is the button's full 72pt slot), so it can be read before the row
  closes. Reaching that point gives a medium haptic tap, as a full swipe in
  Mail does; letting go adds none. Only one row shows its buttons at a time: swiping another row or
  scrolling the list closes it.
- Reordering by dragging: the Inbox and Today's Unplanned section, which
  are in the order [task-order.md](./task-order.md) describes. The code is
  `components/reorder/` (`useRowDrag`, `RowCopy`, and the pure
  `row-slots.ts`), which the task page's checklist uses too.
  - **How it starts:** rest a finger on a row for 250 ms (`ROW_HOLD_MS`),
    then move it up or down. Nothing shows until the row is picked up. A
    finger that moves sooner scrolls or swipes, one that lifts taps, and
    one that stays still gets the system's menu at about 500 ms, all as
    before. Tried first and not kept: a pan that takes the touch after a
    long press (`activateAfterLongPress`). The system's menu then never
    opened, on any row. A handle on each row was not built: the row's
    trailing edge is where a swipe left starts, and a handle there is a
    fourth thing to hit on a row that already has a circle, a link and a
    swipe.
  - **One gesture for the list,** on the box around its rows, not one per
    row: a row whose view is moved in the list loses its touch. The
    gesture is a pan with `manualActivation`. It fails as soon as the touch
    isn't a pick-up (it lands off the movable rows, moves more than 8
    points before the hold is up, or moves sideways after), because the
    scroll view waits for a gesture that hasn't decided. The 8 is under
    the 10 points a scroll view itself waits for.
  - **The held row** is hidden and drawn a second time over the list
    (`RowCopy`), 2% larger with a soft shadow, and in dark mode a light
    rim, since a shadow can't be seen there (as a lifted calendar block).
    The copy follows the finger on the UI thread and stays inside the rows
    it can move among. Picking up gives a medium haptic tap, as lifting a
    calendar block does.
  - **The other rows part** as the copy's top edge passes the middle of
    each: React puts the hidden row in its new place and the rows' own
    layout animation (180 ms, below) slides them. Each pass gives a
    selection tap. The places are worked out from the other rows' heights
    without the held row, so a tall row and a short one can't swap back and
    forth under a still finger.
  - **Near the top or bottom of the list** the list scrolls under the
    finger, faster nearer the edge (`edgeScrollSpeed`, shared with the
    calendar), once the finger has moved toward that edge. It stops when
    the movable rows' own end is in view. The edges are the header's and
    the tab bar's, not the screen's. The scroll view sets
    `scrollToOverflowEnabled`: React Native otherwise stops a scroll made
    in code a tab bar's height short of where a finger can scroll, and the
    copy went on without the list. Rows the list draws as it scrolls
    (past its first 30) join the rows the held one can pass.
  - **Dropped,** the copy settles into the hidden row's place over 220 ms,
    a little longer than the rows take to part, and is then swapped for the
    row in one commit, so nothing jumps. The move is one `tasks.update`
    with the new key (`keyForMove`), optimistic like every other change,
    with the same error alert if it fails. The list keeps the dragged
    order until its own tasks change, so there is no frame of the old
    order between the drop and the optimistic update. A drag the system
    cancels (a call, a notification pulled down) puts the row back.
  - Off in select mode and for search results. Overdue, Planned, Upcoming
    and tag rows don't move: those lists are in order by date.
  - With VoiceOver, a movable row has the actions "Move up" and "Move down"
    (a place among the movable rows), saved as a drop is.
- When the tasks of the list on screen change, its rows move (180 ms): a
  row that leaves fades while the rows under it slide up over it, a row that
  comes back is uncovered as they slide down, and a row that changes section
  slides there. So a completed, deleted or rescheduled task closes up, and
  Undo opens the gap again. A change of list moves nothing.
  - These are Reanimated layout animations (`layout` and `exiting` on each
    row's box in `TaskRows`), and only the list on screen has them: the
    props are set from `isShown` and so are given again each time a list is
    shown. iOS takes down the native views of a list that isn't displayed,
    and Reanimated drops a view's animations when its native view goes, so
    rows that were set up once stopped sliding after the first chip tap. A
    hidden row that kept its exit would also fade out over the list that
    replaces it.
  - Rows have no `entering`: one would also run on the rows a list builds
    after it is shown, in the frame after a chip tap.
- Marking a task done fills its circle and strikes its title through at
  once, with a light haptic tap from the circle or the menu. The circle
  (`components/ui/checkbox.tsx`) is a `Pressable`, dimmed only while held: a
  `TouchableOpacity` fades back over 250 ms, which left a new check faint
  for about 170 ms. The row stays for a beat (100 ms) and then
  leaves, or moves to "Done" in Today and in a tag's list. The beat is as
  short as leaves the check seen in its place: with the write and the next
  frame, the check has been on screen for about 200 ms when the row starts
  to fade, and it fades with the row. At 300 ms the list answered a third
  of a second after the check. The write waits for the beat, so a second
  tap inside it cancels with nothing sent; the beat's timer belongs to the
  screen, so the write still happens after a switch to another list or tab.
  Marking a done task not done is immediate.
- In the frame the check is drawn, "Completed “title”" with **Undo** shows
  just above the tab bar, or above the keyboard while searching
  (`components/tasks/completed-notice.tsx`), for 4 seconds, 20 with
  VoiceOver on, which also announces it. The next completion replaces it.
  Undo inside the beat stops the write. After it, Undo marks the task not
  done, and the task is back where it was: completing a task doesn't change
  its place in a list ([task-order.md](./task-order.md)). Delete asks first
  and has no undo. While the notice shows, the list has its height more room at the
  bottom, so the last row can be scrolled out from under it.
- Search: a native search field in the header (`Stack.SearchBar`, placed
  `stacked`; the workspace's sidebar has its own field instead, always
  shown, `SidebarSearch`: the header's moved 12 pt in once the inspector had
  opened and closed, as UIKit worked its margins out again), hidden under
  the bar until the header's magnifying
  glass is tapped, which shows it with the keyboard up, or the list is
  pulled down. While it holds text the chips are hidden and the list shows every loaded
  task whose title, notes or a tag's name contains the text, under "To do"
  and "Done", done tasks included. Case and accents don't matter. It filters
  what `useTasks` already has, with no request; the rule is `searchTasks` in
  `apps/native/components/tasks/task-search.ts`. A result shows what matched,
  on a tint: in its title, in a tag's name, and, when the title holds no
  match, in a line of its notes under the title that starts a few words
  before the match (`matchedNotes`). In the workspace the match is set bold
  instead: the tint was drawn about half a letter left of the match in the
  sidebar's titles. There a search of one letter is marked only where a word
  starts with it, not at "sli**de**s" for "de" or at every "r" of a row's
  title and tags, or, where no word does ("Meal prep" for "r"), at its first;
  for one letter, a tag's name isn't marked inside a word ("Work"). The ⌘K palette marks its rows the
  same way, and names where each task is, as the web's command bar does
  ("Today", "Dec 9", "Inbox"). The sidebar's search text
  is held outside the field (`useSearchText`), so picking a list on the rail
  ends a search, and no rail icon is marked while one shows. The tint is `MatchText`
  (`components/ui/match-text.tsx`) over `matchParts` (`lib/match-parts.ts`),
  which any other search can use. Closing the search shows the
  list that was on screen before. A search that finds nothing shows a
  magnifying glass over "No results", centred between the header and the
  keyboard, or the tab bar once the keyboard is down (`NoResults`, in
  `components/ui/no-results.tsx`, which event search shows too).
- Tags: "Tags" in the header's ⋯ menu is a submenu, "New tag" and one item
  per tag, which open the `/tag/new` and `/tag/<id>` sheets
  (`apps/native/components/tags/tag-editor.tsx`): name, color, icon, Delete.
  Tags moved under ⋯ when Select joined the header: four buttons crowd the
  title once it is small.
- Selecting several tasks:
  - It starts from "Select" in the ⋯ menu, with nothing picked, or from
    "Select" in a row's long-press menu, with that row picked.
  - While selecting, a row's circle is its selection mark and a picked row
    is tinted. A tap anywhere on a row picks it or lets it go: a `Pressable`
    lies over the whole row (`TaskRow`), so its link, its menu and its
    circle are out of reach, and its swipe is off. To VoiceOver each row is
    one button, selected or not.
  - The title is the count ("3 Selected", or "Select Tasks" with none), the
    header's left button is Done, and Search, ⋯ and New task are gone.
  - The header's right button is Select All, which picks every task of the
    list on screen, its Done section and the rows not yet drawn included.
    Once they are all picked it reads Deselect All and lets them go. Tasks
    picked in another list stay picked either way. It is off for a list
    with no tasks. Done and Select All are in the title's typeface, as the
    calendar's Today is (`style` on `Stack.Toolbar.Button`).
  - The actions are one bar in the screen's native bottom toolbar
    (`components/tasks/selection-bar.tsx`): Schedule, Tag, Complete, Delete,
    each dimmed and off while it has nothing to act on, in the title's
    typeface (SwiftUI's `font` modifier takes the family's name). Each word
    has a share of the bar in proportion to its length, so the room
    between the four is even on a 390pt screen. A "More" menu for Tag was
    not needed: four words fit. The toolbar is drawn
    where the tab bar is, so the tab bar hides while selecting (`hidden` on
    `NativeTabs`). That is why the picked IDs are a jotai atom
    (`components/tasks/task-selection.ts`) and not the screen's state: the
    tab layout reads it.
  - The bar is a single toolbar item holding the four labels
    (`Stack.Toolbar.View`), not four toolbar buttons. iOS gives every
    toolbar button with a text label a glass capsule of its own, whatever
    `sharesBackground` says, and the row under them showed between
    them. The item has an explicit width and height: the toolbar sizes
    the glass from those, not from what is inside it. The list scrolls
    under the bar as it does under the tab bar, and its last row stops
    above it.
  - The list ends above the bar. `SelectionBar` draws the page's colour
    from the bar's top edge to the bottom of the screen, and a 24pt fade
    to it above that, so no row is behind the glass. The screen also asks
    iOS for the soft scroll edge at its bottom (`scrollEdgeEffects` in the
    tab's `_layout.tsx`), but that only blurs: the words of a row behind
    the bar still read through it, among the bar's own four.
  - The item is a SwiftUI `Host` (`@expo/ui/swift-ui`) holding two `Menu`s
    and two `Button`s, not a React Native `View`. iOS turns off frame layout
    on the view it puts in a toolbar item and gives it size constraints.
    React Native recycles a `View`'s native view when it is removed, so
    the next `View` created got that one and sat at the top left of the
    screen: the Undo notice after Complete, which is created as the bar is
    removed. Expo's views are never recycled. A header's
    `Stack.Toolbar.View` (`TabTitle`) is hosted another way and is fine.
  - **Schedule** is a native menu: Today, Tomorrow, This weekend (the coming
    Saturday, or today on a weekend), Next week (the next Monday), No date.
    The days are `scheduleDays` in `components/tasks/schedule-days.ts`. It
    sets the start date as a row's swipe does, and No date also clears the
    time, which puts a task back in the Inbox. Under those, "Pick date…"
    opens a month of days in a small sheet (`/pick-date`, a form sheet in
    the tab's stack, as the calendar's "Go to date…" is), titled with the
    count ("Schedule 3 tasks"). No day is chosen there; a day picked is
    the start date.
  - **Tag** is a native menu of every tag. A tag every picked task has is
    checked, and choosing it takes it off them all. Any other tag is put
    on those that don't have it. It is off while there are no tags.
  - **Complete** marks the picked tasks that aren't done, with no beat, and
    shows one notice, "Completed 3 tasks", whose Undo marks them all not
    done. If a write fails the notice
    goes, as it does for one task.
  - **Delete** asks once, with the count, and has no undo.
  - A repeating task is changed for this occurrence only, by all four,
    with no question per task. Delete says so in its question when a
    repeating task is among those picked. A row alone still asks which
    occurrences to delete, and still can't move a repeating task to a day.
  - Every action ends selecting and writes each task with the mutation a
    row uses: the API has no call for several tasks. The list changes at
    once; a write that fails shows the usual alert, one per task.
  - A task stays picked when another chip or a search is on screen, and the
    count is of every picked task, so tasks from several lists can be
    acted on together. While the search field is open the header is that
    field: the count and Done are back when it closes, and the toolbar
    works throughout.
- Data hook: `packages/state/src/hooks/use-tasks.ts` (imported via `@kompose/state/hooks`)
- Editor: the `/task/new` and `/task/<id>` pages, opened from both the Tasks
  and Calendar tabs with `router.push`. See
  [mobile-task-editor.md](./mobile-task-editor.md).

### Forms

`apps/native/components/form/form.tsx` holds what an editor page is built
from, so every editor has the same sizes and behaviour:

- `FormScroll`: the page's scroll view. It takes the page's `heading` and
  the `title` the bar shows once the heading has scrolled out
  (`ScrolledBar`). Its content is at least as tall as
  the room between the bar and the bottom of the screen, so a last section
  that grows reaches the bottom. It moves with the keyboard, keeping the
  field being typed in above it, and scrolls a picker into view when a row
  opens one that reaches below the screen. The bars' heights are insets the
  page sets itself (`contentInset`, with
  `contentInsetAdjustmentBehavior="never"`), not ones iOS adds. React
  Native puts a page back where it was each time the keyboard's frame
  changes, and won't put it higher than minus the inset it was given; with
  iOS's own inset that was 0, so a page at its top went up under the bar
  and a title of two lines or more had its first lines behind the buttons.
- `FormHeading`: the heading of a page that only shows something, its title
  at 26pt and the lines under it that say when. An editor has its title
  field there, a `FormTextArea` at the same size.
- `FormNotes`: the notes card that ends an editor. It takes the height the
  page has left (two lines at least, 72pt) and all of it is the field.
- `FormSection`: a card of items with a hairline between them, with an
  optional heading above and note below. Anything that isn't a `FormRow`
  goes in a `FormItem`, which draws the hairline.
- `FormDestructiveButton`: a card that is one centred red button: Delete
  tag in the tag sheet and Sign out on the Account page. A page's Delete is
  in its ••• menu instead.
- `FormRow`: a label on the left, controls on the right, 52pt tall or more.
  Its children render under the row: a `FormDrawer` for each picker the row
  opens. The row is clipped, so a picker is uncovered as its row grows.
- `FormChip`: a value in a pill, dark while its picker is open. `FormMenu` is
  a chip that opens a native menu; an option with a `color` shows it as a dot.
  In a `FormScroll` it is a plain chip until the page is at rest, then
  the native menu (`AtRestContext`): building the page's SwiftUI menus as it
  opened took about 25 ms of the opening.
  `FormStepper` is a whole number with minus and plus. `FormWeekdays` is the
  days of the week as seven circles; beside it an event's weekly repeat has a
  chip for Monday to Friday, marked while those are the days: "Weekdays" on
  the phone and "Every Weekday" in the workspace, where beside "On"
  "Weekdays" read as the days chosen, and "Select Weekdays" as a second
  control for them. All are filled with `VALUE_FILL`: the
  theme's `secondary` in light and its `accent` in dark, where `secondary`
  is two points of lightness off the card and a pill could hardly be seen.
- `FormChoiceGrid` and `FormChoice`: circles to choose one of (a tag's
  colour and icon, an event's colour), seven to a row. A circle is as wide
  as it takes for the seven to reach both edges of the card.
- `FormDrawer`: a picker's place under its row, with whatever goes with the
  picker (a "Remove" chip). `DayPicker` (a month of days, see "Picking a
  day" below), `FormTimePicker` (the iOS time wheels) and `FormWheel` (a
  wheel of choices) go in one. Call
  `animateFormLayout()` before the state change that opens or closes a
  drawer: the drawer and the rows below slide to their new place in 200 ms.
  Nothing fades.
  - A drawer's content is built while the drawer is closed, and kept. A
    closed drawer is clipped to no height and hidden from VoiceOver, so
    opening it only uncovers what is already there, and closing one as
    another opens moves both at once with their pickers in them.
  - iOS takes 45 to 65 ms to build a wheel, and the app stands
    still meanwhile. Built as its row opened, a picker held the row's first
    frames back: the row stood still for about 100 ms after the finger
    lifted (with the old picker's place empty, when one was open) and then
    showed most of the way open in one step. Now the row moves in the frame
    after the finger lifts, 65 to 100 ms sooner (release build, iPhone 18
    Pro simulator).
  - `FormScroll` builds its drawers one at a time, 120 ms apart, once the
    screen has finished arriving (`transitionEnd`), so no pause is long
    enough to feel and none falls in the arrival. A drawer opened before
    its turn is built then, as before. A page in the iPad's inspector has
    arrived as soon as it is drawn, so there the drawers also wait until the
    column has slid in: built during the slide, they held it up, and the
    first open after a launch showed two or three repeated frames (now
    none, eight frames of motion in three takes). The first waits one gap
    after the slide too, as the calendar beside it may be laid out again
    then.
  - The wheels' height is set in code, 216pt: a closed drawer's picker
    needs its size before iOS has reported one. The month of days is React
    Native views and has its own height, the same for every month.
  - Wheels always have a value to show, so "Add time" sets one as it opens
    them. A date doesn't: its month of days opens with no day chosen (see
    [mobile-task-editor.md](./mobile-task-editor.md)).
- `FormTextArea`: a text field that grows with its text. A hidden copy of
  the text sets its height, because the iOS text view sized by its own
  measure drops its last line. Give it a font and a size, and no line height.
  Its placeholder is in the regular weight whatever the font, so a
  placeholder in the title's medium weight doesn't read as typed text.
  `fill` makes it take the height its parent has left.
  - `focusOnOpen` gives it the keyboard when its page starts to slide in
    (the stack's `transitionStart`), which is how a new task or event opens
    on its title. It takes no `autoFocus`: iOS then brings the keyboard up
    before it starts the slide, and a New task answered the tap 20 to 30 ms
    later (570 to 640 ms, against 565 to 595), and the first of a launch
    about 100 ms later (710 to 740 ms, against 620 to 630).
  - A drag that starts on the field scrolls the page
    (`rejectResponderTermination` off). By default a React Native text
    field keeps the touch, and takes the keyboard when the drag ends inside
    it, as most drags do in a title or notes as tall as the screen.
- `FormTitleReading`: the "Saves as …" line under a title that is read as
  it's typed, in the new-task and new-event pages.

Text is 17pt for labels and 15pt in chips; touch targets are 44pt. Settings
pages are made of the same `FormSection` cards, so a row looks the same in
an editor and in Settings.

### Picking a day

`apps/native/components/form/day-picker.tsx` holds `DayPicker`, the one
calendar a day is picked from: the Start and Due rows of a task, an event's
Starts and Ends, the end date of a task's or an event's repeat, "Pick date…"
for selected tasks and the calendar's "Go to date…". It replaced SwiftUI's
graphical `DatePicker`, which always draws some day as chosen (so an unset
date had to be set to today for its calendar to open) and is set in the
system font.

- **What it shows.** A heading with the month and year and ‹ › at its right,
  the weekdays, and six weeks of days, so every month is the same height.
  The week starts where the Month view's does (`WEEK_START` in
  `components/calendar/month-grid.ts`, which also makes the weeks:
  `monthGridWeeks`). The chosen day is filled, today is ringed, the days of
  the months before and after are quieter and can be tapped too (the grid
  then slides to their month). With no `value` no day is filled, and
  nothing changes until one is tapped.
- **Sizes.** A day's cell is 44pt tall and a seventh of the grid wide, its
  circle 38pt, its number 17pt. ‹ and › are each one column wide, so they
  sit over Friday and Saturday. The heading starts 16pt into a card, level
  with a row's label. The numbers stop growing with the system text size
  at 1.3 times, because a cell is a fixed size.
- **A swipe turns the month.** The months are pages of a native paging
  scroll view, sideways, so the swipe has the system's own feel, and on a
  pushed page iOS decides between it and the swipe back as it does for any
  sideways scroller. The scroll view is 2,401 pages wide (a hundred years
  each way from the month it opened on) and only the month in view and the
  one on each side are drawn, each at its own page's place, so nothing is
  moved or redrawn when a swipe ends. The heading changes when a swipe is
  half way. ‹ and › change the heading at once and slide the page; a tap
  that comes while a slide is going ends that slide first.
- **A month far off.** The heading opens the twelve months of a year in
  the grid's place, with ‹ › stepping the year. The month the days are on
  is filled and this month is ringed. A tapped month shows its days. A
  wheel of months and years was the other choice; this one is in the app's
  type and builds nothing native.
- **`minimum`** is the first day that can be picked (an event's start, for
  its end). Earlier days are dimmed and can't be tapped, ‹ is off in that
  day's month, and a swipe stops there: the scroll view's left inset is
  negative, which is where UIKit stops it.
- **When the value changes from outside** (a date typed in a title, an end
  moved with its start) the grid goes to the value's month.
- **It is drawn again only when what it shows changes.** A form draws its
  rows again with every letter typed in its title, closed pickers
  included. A month's page (`MonthPage`) is memoised on text props, the
  month, the chosen day, today and the minimum. That this matters is
  reasoned from the 126 cells of a picker's three pages, not measured.
- **VoiceOver.** Each day is a button whose frame is its own cell, labelled
  "Tuesday, December 8" (with the year when it isn't this one, and "Today,"
  first on today), selected when chosen and dimmed when it can't be picked.
  The pages either side and the weekday row are hidden from it.
- **In a sheet.** react-native-screens takes a scroll view that is a direct
  native child of a form sheet's content for the sheet's own and gives it
  the whole sheet's frame. React Native folds plain wrapper views away, so
  in "Go to date…" the month pager became that child and was drawn over
  the heading. The view around the pager is kept (`collapsable={false}`).
- **With Reduce Motion on** the month changes without a slide.
- Not built: a way back to today from a far month other than paging or the
  months of the year, and a range drawn between two days.

### Google calendar visibility picker

- Shared persisted state:
  - `packages/state/src/atoms/visible-calendars.ts`
- Picker UI, the Calendars submenu of the Calendar tab's ⋯ menu:
  - `apps/native/components/calendar/calendars-menu.tsx`
- Google accounts / calendars / events:
  - `packages/state/src/atoms/google-data.ts` (accounts, and calendars per account)
  - `packages/state/src/hooks/use-google-events.ts` (imported via `@kompose/state/hooks`)

### Calendar implementation

- Layout: `apps/native/app/(tabs)/(calendar)/_layout.tsx`
- Screen: `apps/native/app/(tabs)/(calendar)/calendar.tsx`
  - Includes the time gutter and the strip of days. It opens the event,
    and task pages and the workout and calendar-list sheets with `router.push`; see
    [mobile-event-editor.md](./mobile-event-editor.md).
  - Pull-to-refresh waits for its own requests to settle and restores the scroll position. Background fetches do not control its spinner or scroll restoration.
  - Reads directly from the normal granular task/account/calendar/event caches.
  - The months of events it reads follow the view a moment behind
    (`useDeferredValue` on the windows given to `useGoogleEvents`). A
    change of view or of month is drawn first from the events already
    listed, and the by-day lists for the new months are made after that.
    Switched with the view, they brought a second render straight after
    the first, about 30 ms in which a day picked in Month could not show.
- Header: the title is the months of the days in view (`visible-months.ts`:
  "December 2026", "Nov – Dec 2026", "Dec – Jan 2027"). There are no previous and next buttons;
  a swipe pages, and VoiceOver pages from a day header. The Today button slides
  the strip when today is the next page and jumps otherwise. `go-to-date.tsx` is a form
  sheet in the calendar's own stack that fits a `DayPicker`, the day the
  calendar is on chosen; picking a day sets `currentDateAtom` and closes it. `day-numbers.tsx` is a short
  sheet in the same stack. There the sheet's content starts under its
  title bar, so it takes only the height limit from
  `useShortSheetScrollProps`, not its padding for the bar.
- Blocks (`calendar-blocks.tsx`; `block-fit.ts` decides which whole rows and
  lines fit): a block sets its own text sizes from one scale, which holds the
  system text size (capped at 1.5), so the system's scaling is off on its
  texts. A block with the 1-day view's column to itself is 1.15 times larger.
  A title wraps onto as many whole lines as its block holds before it is
  cut with an ellipsis; the time and details take the room left under it,
  so they go before the title is cut, and a 45-minute block with a
  two-line title shows no time.
  A title keeps its words whole. It is cut after a whole word ("Design
  review…"), and before a word too long for a line of its own, with no
  hyphen put into a word. When even the first word is too long for a line,
  that word is cut on one line ("Quart…"). iOS does neither by itself: it
  cuts the last line mid-word and breaks a long word across two lines. So
  the title is laid out with one line more than it may take, out of sight,
  and words go from its end until what is left fits (`BlockTitle`;
  `wholeWordsThatFit` in `block-fit.ts` reads the lines iOS reports). The
  first draw of a title that needs cutting is a frame behind.
  A block under 45 minutes, and an all-day bar, keep one line.
  A short block is drawn at least 22pt tall, one line of title with room
  around it, as Apple Calendar draws a short event: a 15-minute block is
  otherwise a 14pt strip. It grows only into room that is free: no further
  than the next block to start under it in its day (`minBlockHeight` in
  `block-fit.ts`). Only the drawing grows. The block's times, and what a
  drag or a handle does, are as before; the bottom handle sits on the drawn
  edge.
  A block 80pt or taller keeps its text in view while its top is scrolled
  away, as Apple Calendar does: the text (a task's checkbox with it) is
  drawn at the top of the block's part on screen, or of its next stretch
  that no block is drawn over, while a title line fits there
  (`title-pin.ts`). In the workspace only a block drawn across it counts,
  not one in the lane beside it. `PinnedText` moves it with one transform from a worklet
  that reads the grid's scroll offset (`GridScrollTopContext`), so a scroll
  draws no block again. Shorter blocks are not pinned. Pinned text is cut
  to the whole lines that fit above the bottom of the block (or of that
  stretch), so the block's edge never runs through a line: the same worklet
  sets the text's height from where each line ends (`lineBottoms` and
  `wholeLinesHeight` in `block-fit.ts`). The title's first line always
  stays.
  A block narrower than 72pt (side by side in the 3-day view) drops the time
  and takes a 10pt title and 2pt side padding, so short words ("Lunch",
  "Dentist") fit a line. Two side by side in a 3-day column are about 52pt
  each on an iPhone 17, which holds six or seven letters a line.
  A group of side-by-side blocks draws only the columns a title can be read
  in (`shownColumns` in `block-fit.ts`): 46pt each at the default text size,
  which is seven letters of the 10pt title, and what two side by side have
  on a 375pt phone. Three side by side in a 3-day column would be 35pt
  each, which holds two letters and an ellipsis ("Lu…"). So a group with
  more columns than fit draws the ones that do, and a 28pt "+N" tile at
  its right for the rest (`more-blocks.tsx`): three or more at once in a
  3-day column are one block and "+2", four in a 2-day column are two and
  "+2", and the 1-day view fits seven. The tile covers the hours of the
  blocks it stands for, in the grey of a control (`muted`) with the count
  in its middle, 11pt in the text colour. As a white card with a small
  count in its corner it read as an event with no title. A tap
  opens a native menu, under the hours the group covers, of every event
  and task of the group (the drawn ones too, since their titles are cut):
  a dot in its colour, its whole title and its times. Picking one opens
  it. VoiceOver reads the tile as "2 more events, 9 – 10 AM". A block left
  out can't be dragged from the grid; its editor moves it. The groups come
  from the shared collision layout (`ItemLayout.group`). The phone has no
  7-day view, so there is no width where no title fits.
  Text beside a one-line title shares its line height, so a 15-minute block
  cuts none of it off.
  A done task is the whole block at 75% opacity with its title struck
  through in the text colour (about 5:1 against the block in light, 6.5:1 in
  dark; an open task is 9:1 or more). Muted text under the fade was 2:1.
  A block under 32pt tall (a 15-minute block is 14pt) takes touches past
  its top and bottom edges until its target is 32pt (`block-touch.ts`),
  but never into a block above or below it: two short blocks share the gap
  between them, and what one side has no room for goes to the other.
- Paging (`apps/native/components/calendar/`):
  - `day-strip.tsx` is the pager. The days sit in one strip: the page in view,
    two pages each side and today's page are drawn, and the day headers, the
    all-day row and the time grid are three rows of it that move together. A sideways drag
    moves the strip on the UI thread (Reanimated and Gesture Handler), so it
    follows the finger with those days already there; on release it settles on
    a spring that carries the finger's speed, a fling pages however short the
    drag, and React draws the next neighbours only once it has landed
    (within 4pt of its resting place; the spring's last point of travel takes
    another 300 ms). Where the days change width (the window, the sidebar or
    the inspector), the page in view is drawn again at once and its
    neighbours 500 ms later (`NEIGHBOURS_WAIT_MS`), after the 280 ms slides. Don't make a page turn set state that the columns read:
    a redraw before the strip moves is what made paging slow.
  - The all-day row (`all-day-row.tsx`) is drawn in the strip too, so its
    bars move with the page; a bar is drawn over the row's days
    (`DayStripRow`'s `over`). `allDayLayout` (`all-day-bars.ts`) makes the
    bars: an event has one for each page it is on, so a page is whole while
    the strip slides, and the two parts of an event meet at the page's edge
    and read as one bar during the swipe. On a page a bar takes the first
    row free on all of its days, the earlier and then the longer event
    first. The row is drawn over the time grid, with a 6pt fade to the
    page colour under its divider (`calendar.tsx`): the bottom edge of a
    block scrolled most of the way out fades there, where a hard cut left
    a thin bar of colour that read as one more all-day event.
  - The day header row and the all-day row are each as tall as the days on
    screen need, and their heights follow a swipe: an animated style
    (`useStripRowHeight` in `day-strip.tsx`) reads the strip's
    place (`pager.position`) on the UI thread, and with the strip between
    two slots the row is between the heights of the days in view from
    each. So the grid under them glides to its place while the page turns,
    and nothing moves after the page has landed. A change the strip doesn't
    move for (Today, a picked date, events arriving) sets the height at
    once, with the days it belongs to. Changing the height once the page
    had landed, even over 180 ms, read as a jump after the swipe.
  - A day has a slot, a whole number of column widths from the strip's
    `origin`. Setting `currentDateAtom` or the day count from anywhere else
    (Today, a picked date, a link) is a jump: the new date takes the slot the
    old one had, so the strip shows it without moving, and days already drawn
    are kept. `day-paging.ts` holds these rules and where a release lands.
  - Agenda (`agenda.tsx`, `agenda-rows.ts`): the screen draws it in place
    of the grid from the same by-day maps (`ItemsByDay`), so nothing is
    sorted twice; `dayItemsInOrder` puts one day's items in a list's order
    and `agendaRows` makes the rows. Its first day is `currentDateAtom`,
    and the screen gives it that as its `key`, so a new date is a new list
    at its top with nothing to scroll to. In this view `useGoogleEvents`
    takes the months of the listed days (`useAgendaDays`) where the grid
    passes `eventWindowsAtom`'s; both read the same per-calendar, per-month
    queries. Its title is the month of the first row on screen.
  - Month (`month-view.tsx`, `month-grid.ts`): drawn from the same by-day
    maps. `weekBars` lays out a week's row: it gives each item a line that
    is free on all of its days in the row, and returns the bars (an item
    is cut where the page's month ends, so its days outside dim with
    their numbers) and each day's "+N". The bars are drawn in one layer
    over the row's days, placed by column and line, so a bar can cross
    days. A phone's cell has room for three bars and the "+N" line; at a
    larger text size it has fewer lines, the last one is the count on a
    day with more, and a bar on that line still shows on its other days.
    The months are pages of a strip like the
    day strip, with the same spring, activation distances and release rule
    (`releasePage`): the month in view is drawn first, two months each
    side follow (so a second swipe finds its month drawn), and a page turn
    draws nothing new until the strip has landed. The month in view is
    `currentDateAtom`'s month, so the header's title, Today and "Go to
    date…" need nothing of their own; a turn sets the date to today or the
    month's 1st (`monthDate`).
    Picking a day: the grid has one tap gesture, which finds the day from
    where the touch is. The picked day's mark is an animated view moved to
    it, and how far the list is open is one shared value (`open`, 0 to 1)
    that the tap starts on the UI thread, so the day is marked and the
    list starts to open while React is still drawing the list. The picked
    day is `currentDateAtom`'s date, and the Month view keeps only whether
    its list is open. Nothing is laid out again as the list opens: each
    week's row moves up over the lower part of the one before it (a
    transform), its bars fade out and its dots fade in, and the list
    (`month-day-list.tsx`) follows the last row's bottom edge. So the same
    value follows a finger dragging the list's heading down. A week's row
    is drawn again only when it gains or loses the picked day (for
    VoiceOver's "selected"). The list's rows are the agenda's
    (`DayItemRow` in `agenda.tsx`).
    A row keeps its whole height in the layout while it is drawn small, so
    what VoiceOver has for a day (`DayFrame`: its label, "selected", and
    the double tap that picks it) is a layer of its own in the row, scaled
    with `open` to the height the week is drawn at. Laid out with the row,
    a day's frame was a whole week tall over weeks drawn 40pt apart, and
    its middle, where a double tap or a test's press lands, was in a day a
    week or two later. `agent-device snapshot -i --json` shows the frames.
    Opening a day: the day view's grid stays built under the Month view
    (`calendar.tsx`), with no day columns (`useDayPager`'s `drawn`), so
    opening one draws three columns and not the whole grid, and the grid
    keeps its scroll. The month leaves with a custom `exiting` animation
    (`zoomIntoDay`), which Reanimated runs when React removes it, in the
    commit that draws the columns. The tap that opens the picked day
    darkens it on the UI thread, since its mark is there already and
    nothing else would change until the columns are drawn. Measured on
    the iPhone 17 Pro simulator with release JavaScript, a native tab
    switch reading 391 to 480 ms: a day picked with the list open shows
    its list at 539 to 574 ms, and from the whole grid the weeks start to
    move at 491 ms and the list is open by 691 ms. The second tap darkens
    the day at 374 to 459 ms and the day view starts to show at 508 to
    648 ms, where one tap went from the month to the day view at 592 to
    668 ms before there was a list. React commits the columns about 50 ms
    after the tap; the rest is iOS building their views.
    In this view `useGoogleEvents` takes five
    months of windows (`useMonthWindows`): one request per shown calendar
    and month, of which the day view has usually loaded one or two, and
    one more per calendar for each month turned. On the iPhone 17e
    simulator with release JavaScript, the month is drawn 23 ms after the
    menu's choice arrives and the four months beside it by 100 ms.
  - Search (`search.tsx`, `use-event-search.ts`, `event-search.ts`): the
    server does the matching. `googleCal.events.list` takes a `query` and
    filters the calendar's events for the window by title, place and
    notes, so the app sends one request per shown calendar for each
    search and no server code is added. The window is whole months, the
    same all month, so the server's cached copy of each calendar's events
    answers every search after the first. A request waits 250 ms after a
    keystroke and the next keystroke drops it (the query's abort signal),
    so only a pause in typing reaches the network; the field itself is
    never held back. Each search is its own set of queries, so the hook
    keeps the events of the last one every calendar answered and shows
    those until the next is answered. The queries' keys are under each
    calendar's events key, so an edit, a sync and signing out reach them.
    `searchRows` makes the rows from `googleEventsByDay`, and the screen
    draws them with the Agenda's `DayHeading` and `EventRow`.
  - The search field is a text field in a bar item of the search screen
    (`Stack.Toolbar.View`, which iOS gives the bar's glass), sized and set
    like the Tasks tab's native field, and the screen fades in
    (`animation: "fade"`) rather than sliding, so the search opens in
    place. The field takes the keyboard when the fade starts, as a new
    event's title does. It is not a `Stack.SearchBar`:
    - The Tasks tab's field is always in its bar and stays folded away
      because the list under it scrolls. The calendar has no list for the
      bar to follow, so a field kept in its bar is a row that never goes
      away.
    - A field put in the bar only when it is asked for can't take the
      keyboard for 200 to 280 ms, from the menu or from a plain button, so
      it showed closed under the title first and then opened: the two
      stages the pushed screen had.
    - Measured as the day tap above (a tab switch reads 371 to 432 ms):
      the keyboard starts up at 599 to 751 ms, where it was 1110 to 1598,
      and the field and its ✕ are drawn by 989 to 1151 ms, where the open
      field was drawn by 1244 to 1665. The bar's glass goes on settling
      round the new items for about 300 ms more.
    - From the header's button, on the iPhone 17 Pro simulator (a tab
      switch reads 438 to 480 ms and has settled by 812 to 847): the
      search starts to fade in at 619 to 625 ms and has settled with the
      keyboard up by 1019 to 1186 ms. From the ⋯ menu it had settled 1223
      to 1515 ms after the menu's row was tapped, itself a second tap.
  - The calendar stack names `calendar` as its first screen
    (`unstable_settings`). Without that the tab opens on the screen whose
    file name is shortest.
  - `day-items.ts` sorts every loaded event, task and workout under its days
    once. `day-column.tsx` is one day's header and column; each
    is memoized and takes its day as a `YYYY-MM-DD` string, so a page turn
    redraws none of them. Keep their props stable (`useCallback`, the same
    array from the by-day maps).
  - `time-grid.tsx` is the grid's scroller and its pinch. Which text fits a
    block depends on the block's height, so the blocks are laid out in
    JavaScript, too slow to redo on each frame of a pinch. The pinch
    instead sets one transform on the laid-out grid, in a worklet on the UI
    thread: stretched to the new hour height (text included) and moved to
    where it would be scrolled. On release the screen draws a new `TimeGrid`
    (a new `key`) laid out at the new height and scrolled to the same
    place, which replaces the stretched one in one commit, so the hours
    don't move; only the text goes back to its own shape. That takes about
    200 ms after the fingers lift (production-mode JS in a dev client).
    Two fingers also scroll the native scroll view; the transform takes the
    scroll offset out again, so a pinch doesn't scroll. The pager and the
    block drag take one finger only.
  - Everything on the grid takes the hour height as a prop (`hourHeight`).
    The block text's cut-offs in `calendar-blocks.tsx` are in points, named
    as minutes at the default height; `shownMinutes` converts. A block is
    drawn at least 15pt tall, which is more than 15 minutes below 60pt an
    hour (`minDrawnMinutes`), and the collision layout uses the same length.
  - A drag up or down scrolls the grid instead (the pan fails after 10pt of
    vertical travel), and the pager is off while a task or event is held, so
    the drag gets every move. Days drawn ahead are hidden from VoiceOver; a day
    header's increment and decrement actions page.

### Settings + Theming

Settings is a list that pushes into pages, in one native stack
(`apps/native/app/(tabs)/(settings)/`), so the back swipe and the title
moving from large to inline are iOS's own.

- **The list (`index.tsx`)** has the account at the top, then Appearance and
  Notifications, a Connections group with a row per plugin, and AI agents.
  Each row shows its state on the right: the appearance, which reminders are
  on ("Tasks, events", where either of the two task switches counts, or "Not allowed" with a warning mark when one is on
  and iOS hasn't allowed notifications), "2 accounts", "Connected", "Not
  connected", or how many AI apps are connected. A plugin row shows a warning
  mark with "Reconnect" when an account needs reconnecting, and with "Not
  syncing" when this phone's last sync sent nothing.
- **Pages:** `account.tsx`, `appearance.tsx`, `notifications.tsx` (see
  "Reminders"), `agents.tsx`, and
  `connections/[plugin].tsx`, which draws any plugin from `@kompose/plugins`.
  Unlink and Sign out ask before they act.
- **Every page is built from `components/settings/settings-list.tsx`**
  (`SettingsPage`, the scroll view clear of the header and the tab bar;
  `SettingsRow`; and `SettingsLink`, a row that opens a page) inside the
  `FormSection` cards the editors use. Row titles are 17pt, values
  and second lines 15pt, headings and footers 13pt. Use these for a new page
  so sizes stay the same across Settings.
- **Large text:** from a font scale of 1.2, a row's value and its actions
  move under its title, so nothing is cut off or squeezed.
- **What the phone knows about each plugin** (its icon, how to ask the phone
  for its data, and why its last sync sent nothing) is one table keyed by
  plugin ID, `pluginSettings` in `components/settings/plugin-settings.ts`. A
  new plugin adds a row there.
- Color scheme hook (derived from the Uniwind theme, with SecureStore
  persistence) and the list of appearance choices:
  - `apps/native/lib/color-scheme-context.tsx`
- React Navigation theme tokens:
  - `apps/native/lib/theme.ts`

### Auth + RPC

- Better Auth client: `apps/native/lib/auth-client.ts`
  - Includes Expo `lastLoginMethodClient` for "Last used" auth UI hints.
- Session gating:
  - The root layout subscribes through `authClient.useSession()` and starts
    realtime sync with the authenticated user's ID. AppState changes pass foreground
    status to the shared hook, which disconnects after 30 s in the background and
    reconnects on return.
- oRPC client (cookie injection + required server URL):
  - Uses `expo/fetch` for streaming and forces `credentials: "omit"` on
    authenticated requests because the session cookie is attached manually.
  - `apps/native/utils/orpc.ts`
  - Sign-out resets every cached query (`queryClient.resetQueries()`), and
    sign-in marks every one stale, so no list of query keys has to keep up
    with the app. It is a reset, not `clear()` or `removeQueries()`: those
    drop a query from the cache without telling the shared Jotai query atoms,
    which would keep the last session's data and show it after the next
    sign-in.
- Google / Apple social sign-in buttons (shown by the root layout when signed out):
  - `apps/native/components/social-auth-buttons.tsx`

## Safe area handling

**Do NOT use SafeAreaView.** Instead:

1. **For screens inside a Stack**: Use `ScrollView` or `FlatList` with `contentInsetAdjustmentBehavior="automatic"` - this automatically adjusts for headers, tab bars, and device notches.

2. **For header controls**: Use `Stack.Toolbar` items instead of custom header Views.

Example:
```tsx
<FlatList
  contentInsetAdjustmentBehavior="automatic"
  contentContainerStyle={{ paddingHorizontal: 16 }}
  ...
/>
```

## Editor behavior

See [mobile-task-editor.md](./mobile-task-editor.md) and
[mobile-event-editor.md](./mobile-event-editor.md) for editor layouts,
creation flows, and recurrence scope prompts.

## Dependency baseline

Expo and React Native versions are listed above; exact Expo package versions
and the Uniwind version live in `apps/native/package.json`. Tailwind CSS uses
the root workspace catalog.

## Local troubleshooting

Restart Metro with `bun run dev:native` after route-resolution problems.
Use `bunx expo start --clear` from `apps/native` only when troubleshooting a
stale Metro cache; clearing it on every normal start makes startup slower.

If simulator Google OAuth fails while device sign-in works, keep the server
hostname consistent throughout the flow. For a corrupted simulator, erase only
the affected device in Xcode's Devices and Simulators window, then reinstall
with `bun run --cwd apps/native ios`.

## Environment variables

- `apps/native/.env`: copy `apps/native/.env.example`, which already holds the
  local value.
  - `EXPO_PUBLIC_SERVER_URL=https://local.kompose.dev`
  - A physical device needs a URL that is resolvable and trusted from that
    device; the Mac-only Portless hostname is intended for the simulator.

## How to run

### 1) Start the Next.js server (serves `/api/rpc`)

Start the Portless proxy once with `bun run portless:proxy`, then from the repo root:

```bash
bun run dev:web
```

### 2) Start Metro for the native app

From repo root:

```bash
bun run dev:native
```

### 3) Build + run the dev client (iOS)

From repo root:

```bash
bun run --cwd apps/native ios
```

## Apple Health

The app reads HealthKit and sends each day's nutrition totals to the server. What is sent and when is in [`plugins.md`](./plugins.md#apple-health-on-the-iphone).

- **`modules/apple-health`** is a local Expo module in Swift, linked from the `modules` folder with no package of its own. It has two functions: `requestAuthorization` and `dailySums`, which runs one `HKStatisticsCollectionQuery` with daily buckets. Kompose's metric names stay in `lib/apple-health.ts`.
- **`app.json`** has the HealthKit entitlement and two purpose strings. `NSHealthShareUsageDescription` is the one the permission sheet shows. `NSHealthUpdateUsageDescription` is never shown, because the app asks to read only, but App Store Connect rejects a binary that has the entitlement without it (ITMS-90683). All three change the app's fingerprint, so they ship in a new binary.
- **A sync that sends nothing says why in Settings.** HealthKit reads as empty both when it holds no nutrition and when the user refused access, so the Apple Health page then says to check both in the Health app, and its row in the Settings list shows a warning mark. A read or upload that fails shows its error there. The note lives in memory on the phone (`appleHealthSyncProblemAtom`) and clears when a sync sends numbers.
- **The module is null on Android** (`requireOptionalNativeModule`), where Settings says to connect on an iPhone.
- **To test in the simulator:** open the Health app, Browse, Nutrition, pick a type such as Protein, and Add Data. The simulator can't show another app as the source, and has no background delivery.

## Reminders

The phone reminds of a task at its start, tells of a task on the day it is
due, and alerts for an event when Google Calendar says it does. All are
local notifications (`expo-notifications`):
the app schedules them with iOS while it is open, and iOS shows them whether
or not the app is running. There is no push, no server part and no background
fetch.

- **The limit: alerts reflect what the phone knew when the app was last
  open, and iOS keeps 64 of them.** A task or event that is added, moved or
  deleted on another device changes this phone's alerts the next time
  Kompose is opened here. iOS holds at most 64 pending local notifications
  for an app, so the phone has the next 64 of every kind together in the
  next four weeks: all of them for a light calendar, days for a full one.
  Each time the app comes to the front it plans again, which brings in the
  ones after those. Settings says both in its footnote.
- **What reaching a closed app would need** (not built; push needs a
  capability only the owner can add, and background refresh runs when iOS
  chooses and not at all in a simulator):
  1. The Push Notifications capability on the App ID
     (`enableRemoteNotifications: true` in `app.json`, which adds
     `aps-environment`) and an APNs key (.p8) as a server secret.
  2. The phone sends its device token (`getDevicePushTokenAsync`), time
     zone and reminder settings to the server, kept in a table per device.
  3. `plannedNotifications` moves to a shared package, and a server job
     each minute (a Vercel cron route) runs it over each user's tasks and
     Google events, read with the account's stored tokens, for the minute
     ahead.
  4. The job sends what is due through APNs and records each id it sent,
     so a retry or an overlapping run sends nothing twice.
  5. The phone stops scheduling locally what the server now sends, or
     keeps it for offline with the same id as `apns-collapse-id`.
- **Settings → Notifications** (`settings/notifications.tsx`) has a switch
  for task reminders with how long before the start they come (at the start,
  5, 10, 15 or 30 minutes before, or an hour before), a "Due today" switch
  with the time of day it tells at (9:00 AM to begin with; its chip opens
  the time wheels under the row), and a switch for event alerts. All three
  start off. iOS is asked for permission the first time a switch is turned
  on, never at launch. The page's first row says what iOS allows, and when
  that is "Off" a row under it opens the app's page in iOS Settings. The
  choices are saved on the phone (`reminderSettingsAtom`, in the store the
  other on-device settings use). Only what was changed is stored and the
  rest comes from the defaults, so a setting added later has its default
  on a phone that saved its choices before.
- **Which tasks:** one that isn't done and has a start day and a start time.
  A task with only a day doesn't remind.
- **A task can have its own alert**, chosen in the Alert row of its page
  (see [mobile-task-editor.md](./mobile-task-editor.md#layout)): None, at
  the start, or 5 to 60 minutes before. It is the `alert` column of the
  task (nullable text, one of `TASK_ALERTS` in
  `packages/db/src/schema/task.ts`: `"none"` or the minutes as a string),
  set through `tasks.create` and `tasks.update`, so it follows the task to
  every phone. Null, which every task starts with, means the lead time in
  this phone's Settings. `taskAlertMinutes` in
  `components/reminders/task-alerts.ts` turns the two into minutes. The
  switch in Settings still decides whether this phone reminds of tasks at
  all. The web app has no control for it and keeps it: it saves only the
  fields it edits. Occurrences of a repeating task each have the column;
  a new series copies it to every occurrence, a "this and following" save
  writes it to those, and a new repeat pattern's occurrences keep it.
- **Due today:** on the day a task is due, if it isn't done, one
  notification at the time in Settings, with the task's title and "Due
  today" under it. Up to three tasks due the same day get one each; four
  or more get one for the day ("5 tasks due today", then the first three
  titles "and 2 more"), so a morning brings one alert and not a pile.
  Completing the task or moving its due date cancels or moves it, as any
  change does. A task that also starts that day gets both: they say
  different things.
- **Which events:** those on the calendars shown in the Calendar tab, except
  cancelled ones and ones the user declined. An event alerts at each `popup`
  reminder Google lists for it: its own (`reminders.overrides`), or its
  calendar's (`defaultReminders`) when it uses the default. Email reminders
  are Google's to send. An all-day event counts from midnight where the phone
  is, so Google's "1 day before at 9:00 AM" is 9:00 the morning before; it
  alerts only for its own reminders, because the calendar's default for
  all-day events isn't in what the API returns.
- **What a notification says:** the title is the task's or event's; under it
  is the start time ("3:00 PM", with the day when it isn't that day) and for
  an event its place ("3:00 PM · Room 4"). It also shows as a banner while
  the app is open.
- **A tap opens that task's or event's page**, from a cold launch too. A
  task's opens over the tab that is showing; an event's opens over the
  Calendar on the event's day. As with a link, a tap while an editor is open
  leaves it alone. The one notification for several due tasks opens the app
  where it was: no list shows what is due today.
- **A task's reminder has two buttons** (pull the banner down, or hold it):
  "Complete" marks the task done and "In 1 hour" moves its start to an hour
  after it (or after now, when the start has passed), which reminds again
  then. Neither opens the app. "Due today" for one task has "Complete"
  alone.
- **The plan is one pure function**, `plannedNotifications` in
  `components/reminders/planned-notifications.ts`: tasks, events, calendars,
  settings and the time in; the next notifications of every kind out,
  soonest first, over the next four weeks (`PLAN_DAYS`), at most 64 (what
  iOS keeps pending). Events are read for the months those weeks touch (the
  calendar's own month queries), so a task further out never takes the
  place of an event that wasn't read. Each has a stable id
  (`task:<id>`, `due:<task id>` or `due:<date>`, or
  `event:<account>:<calendar>:<event>:<minutes>`), so the
  same data gives the same list. `event-alerts.ts` beside it reads Google's
  reminders and words the event page's Alert menu.
- **When it shows:** at the start of its minute. The plan drops any seconds
  a stored time has, and iOS gets that moment as the trigger's date, not a
  poll. Measured in the simulator on the release build, with the app open:
  iOS handed the app each of four notifications 41 to 117 ms after its
  minute, with expo-notifications' date trigger (a
  `UNTimeIntervalNotificationTrigger`) and with a calendar trigger alike,
  and the banner started to slide in about a second after the minute. That
  second is iOS presenting it. A capture at 2 frames a second, with the
  simulator busy recording, once showed the banner 5 s after the minute.
- **`ReminderSync`** (`components/reminders/reminder-sync.tsx`), mounted at
  the root while signed in, makes iOS's pending notifications the planned
  ones: whenever the tasks, events or settings change and whenever the app
  comes to the front, it cancels what is no longer planned and schedules what
  is new or changed. So completing a task or deleting an event here cancels
  its alert at once. It changes nothing until the tasks (and, with event
  alerts on, every shown calendar's events) have loaded, so a launch with no
  network keeps the alerts the phone had. With the permission taken away, or
  on sign-out, it cancels them all.
- **`app.json`** lists the `expo-notifications` plugin with
  `enableRemoteNotifications: false`. Left to its default the plugin adds the
  `aps-environment` entitlement, which is the Push Notifications capability;
  local notifications don't need it, so the app's entitlements stay as they
  were (HealthKit only). The package is native code, so it changes the
  fingerprint and ships in a new binary, with no step by hand at Apple.
- **To test in the simulator:** give a task a start time two minutes ahead
  and wait, in the app for the banner or on the Home Screen with the app
  closed. Pull a banner down for the buttons. The simulator's Notification
  Centre (swipe down from the top edge) keeps what was shown.

## Task parser

The app parses quick-add text ("call mom tomorrow 3pm for 20m #home") with the
same model as the web's command bar ([command-bar.md](./command-bar.md#create-task)),
on the phone, with no network.

- **`hooks/use-magic-task.ts`** is the way in: `useMagicTask(text, tags)`
  returns the live `parse` (`off`, `reading` or `done`, with the last
  `ParsedTask`) and `resolve()` for submit, as on the web. It loads the model
  on first use and keeps it for the session. Its callers are
  `useTitleReading` in the same file, for the composer and the full New
  task page
  ([mobile-task-editor.md](./mobile-task-editor.md#typing-a-whole-task)),
  and the new-event page, which takes only the day, the start time and the
  length from it
  ([mobile-event-editor.md](./mobile-event-editor.md#typing-a-whole-event)).
- **`modules/task-parser-kernel`** is a local Expo module that does the
  model's math in C (`ios/kernel.c`), because Hermes has no WebAssembly. The
  same math in TypeScript took 240 to 650 ms a parse in Hermes, which
  interprets it; in C a parse takes 7 ms without tags and 18 ms with ten
  (iPhone 17e simulator, release build), so it runs in the app's own thread
  on every change with no debounce. The C repeats the WebAssembly kernel's
  float32 steps in the same order and gives the same results bit for bit;
  `kernel.parity.test.ts` compiles it with Bun and checks that.
- **The pod compiles the C at `-O3`** in every configuration. At Xcode's
  default `-Os` the loops aren't vectorized and a parse is 15 times slower.
- **The weights** (`packages/task-parser/task-parser.bin`, 14 MB, Git LFS) are
  a Metro asset (`assetExts` in `metro.config.js`), read with `expo-asset` and
  `expo-file-system`. They ship like any image: inside the binary, or with
  the first OTA update that needs them, so a parse never waits on the
  network. Later updates download them again only when the model changes.
  Run `git lfs pull` before a local build, or Metro bundles the pointer file
  and the hook reports `off`.
- **The module is null on Android** and in a development build made before it
  existed. The model then fails to load and `useMagicTask` reports `off`, the
  same state as a failed load on the web.

## Production releases

See [ci-cd.md](./ci-cd.md) for fingerprint-based OTA updates, native builds,
submission, and production environment configuration.
