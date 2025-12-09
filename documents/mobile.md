# Mobile app (Expo / React Native)

## Screens

`apps/native` has three tabs:

- **Tasks tab**
  - Inbox, Today, Upcoming, and one list per tag, picked from a row of chips
    under the title. The row scrolls the active chip into view whenever the
    list changes (a tap on a chip at the edge, `?view=today`, a tag added
    or deleted), so the list on screen always has its chip lit beside it.
  - Create / edit / delete tasks.
  - Mark done / mark todo with the row's circle or a swipe right; a
    completion can be undone from a notice above the tab bar.
  - Swipe a row left for "Today" (or "Tomorrow") and Delete; hold it for the
    full menu.
  - Select several tasks and schedule, tag, complete or delete them
    together: "Select" in the header's ⋯ menu or in a row's long-press menu.
  - Uses the existing `tasks.*` oRPC endpoints.

- **Calendar tab**
  - 1–3 day time grid. Swipe sideways to page through the days.
  - Native header: the months in view as the title, Today (in the title's
    typeface), a ⋯ menu and +. The menu has the view (1, 2 or 3 days,
    Agenda or Month), "Go to date…", which opens the iOS calendar in a small sheet,
    and "Calendars", a submenu that shows and hides calendars.
    The title is at the bar's left, as on Tasks and Settings, and shrinks
    before it would push a button off a narrow phone's bar.
  - + opens a new event at the next half hour, in every view: on today when
    today is on screen, otherwise on the first day shown (in the agenda, the
    day of the first row on screen). When no event can be made (no Google
    calendar that can be written to is shown), it opens the action sheet
    that says why and offers a task. It has no long-press menu for a task:
    a native bar button has either an action or a menu.
  - Agenda: the days from today on as one list. Each day has a heading
    ("Today", "Tomorrow", then "Fri, Dec 4"), which stays at the top while
    its items scroll, then its all-day events, and its events, tasks and
    workouts in time order. A row has its start and end times on the left,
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
    - A tap on a day opens it in the day view last used (1, 2 or 3 days).
      The day lights up as the finger lifts (or after a tenth of a second
      of holding, so a swipe that starts on it doesn't light it), and the
      month then fades out while it grows about that day, with the day
      view under it.
    - A swipe sideways moves to the next or previous month and follows the
      finger. Today shows this month, and "Go to date…" the picked day's.
      Choosing a day view in the menu then shows the day the calendar is
      on: today in this month, the 1st of a month swiped to, or the picked
      day.
    - The view is kept until the app is closed, as the day count is.
    - Not built: pull to refresh, a sliding Today, and the region's first
      day of the week (Hermes has no `Intl.Locale`, so weeks start on
      Sunday).
  - Shows:
    - **Scheduled tasks** (tasks with `startDate` + `startTime`).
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
  - A tap on an empty slot outlines the new block there, with "Event" and
    "Task" buttons in a bar beside it. The bar never covers a block
    (`slot-placement.ts`). It goes above the slot, or below it, wherever it
    is in view and covers nothing. When the bar with its words (196pt) would
    cover a block of the day beside the slot's, it is as narrow as the
    slot's own day and shows the two icons alone. When the slot's own day
    has a block on both sides, the bar sits inside the slot, as tall as the
    slot (32pt at least). The bar and the outline keep 16pt from the
    screen's edge. It grows out of the slot over 130 ms and fades over
    100 ms when a touch elsewhere dismisses it. The half that is touched
    lights up at once and stays lit while the editor's page slides over it.
    When no event can be made, "Event" is dimmed and a tap on it says why.
  - Create / edit / delete **Google Calendar** events.
  - Create scheduled tasks directly from the calendar tab.
  - Tap-to-edit scheduled tasks (basic edit/delete from calendar).
  - Hold a scheduled task or a timed event, then drag it to a new time or
    another visible day (`block-drag.ts`, `useBlockDrag` in
    `calendar-blocks.tsx`). It snaps to 15 minutes and shows the new time
    while it moves, and the grid's own scroll and swipe stop while a finger
    is on it. The drop saves at once: the block stays where it was dropped
    until the saved one is drawn there, and a failed save puts it back and
    shows the error alert.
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
      tag's text and the tick. The grid has one session, whose animated
      style the block being dragged takes, so the other blocks cost
      nothing. `blockDraggingAtom` there says a drag is on, for what gets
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
  - Hold an all-day event's bar, then drag it to another day (`BarPlace` in
    `all-day-row.tsx`). It moves by whole days on the same drag session as
    a timed block, with the same lifted look, ticks, edge paging, save and
    question for a repeating event. An event over several days keeps its
    length: the bar moves by the day the finger took it on. The whole page
    the bar was on stays drawn while the drag pages away from it.
    - While a bar is held, the row's other bars fade back to 35%. The held
      bar is carried along the row's lanes, over the bars in them, and at
      full strength the end of a longer bar under it read as part of it
      ("Mom's birthday" followed by the "co" of "Trip to San Francisco").
      Not built: carrying the bar in the lane it would land in. The lanes
      are laid out again when the event is saved, and other bars can
      change lanes then, so a preview would have to lay the whole row out
      on every step of the drag.
    - Not built: dragging between the all-day row and the grid, which would
      turn a timed event into an all-day one or give an all-day one a time.
      The row and the grid each clip what they draw, so a block can't be
      drawn crossing from one to the other; and a task has no all-day form
      on the calendar (web or phone), so a task dropped in the row would
      vanish from it. The editor's "All day" switch does it for an event.
  - Pinch the time grid to change how tall an hour is, from 40 to 120
    points (60 to start with), around the hour under the fingers. The height
    is kept until the app is closed (`mobileHourHeightAtom`, not saved).

- **Settings tab**
  - A short grouped list. Each row opens its own page and shows its current
    state on the right.
  - The account at the top: picture, name and email. Sign out is at the
    foot of the list.
  - Appearance: Light / Dark / System.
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
      day-numbers.tsx      <- A day's health numbers (/day-numbers?date=…)
    (settings)/
      _layout.tsx          <- Stack (for headers)
      settings/
        index.tsx          <- Settings list (/settings)
        appearance.tsx     <- Light / Dark / System
        agents.tsx         <- AI agents
        connections/
          [plugin].tsx     <- One plugin's accounts
  task/
    new.tsx                <- New task page (/task/new)
    [id].tsx               <- Task page (/task/<id>)
  tag/
    new.tsx                <- New tag page (/tag/new)
    [id].tsx               <- Tag page (/tag/<id>)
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

A task, an event and a tag each open as a page pushed on the root stack,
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
  down to its foot, and what scrolls fades out over the 36 points under
  that, about a line of a heading, slowly at both ends (smoothstep), so a
  line halfway under the bar fades instead of being cut through its
  letters. Over 20 points, linearly, the tops of a heading's letters still
  ended on a hard line; started at the buttons' foot, the fade let a
  heading's descenders show under ••• and ✓. When the title
  has scrolled out the bar shows it in small type, as a large title does
  when it collapses. It sits on the buttons' row, centred on the screen
  while it fits, then over all the room up to the buttons, as iOS sets a
  bar's title: on the larger phones a long task's title shows about 25
  letters beside ••• and ✓. Set under the row, it stood 10 points below the
  buttons; with room kept for ••• and ✓ on both sides, it was cut at 14.
  A page that holds little still scrolls its title out: below its
  content it has just the room for that (`useTitleRoom`), and none once
  it is longer. On a short event page with a three-line title, the last
  line stayed in the fade at the page's bottom and the bar never showed
  the title. The task, event and tag pages have it.
  The buttons are native, so `ScrolledBar` keeps their size and iOS's
  margins as numbers, and a page says how many it has on the right. A
  title of several lines goes under the bar first: the
  bar doesn't say the title over lines of it. The lines under the title
  ("Saves as …", an event's day and time) don't hold it back. `ScrolledBar`
  (`apps/native/components/ui/scrolled-bar.tsx`) draws both from the scroll
  offset, so a page at its top, or sliding in, has a clear bar. Every page
  with a bar of no background has one: these pages and the Settings pages. iOS's own
  edge effect is off for them (`scrollEdgeEffects` `top: "hidden"`): its soft fade left a title's
  words showing between the buttons and behind the clock, and its "hard"
  one draws a band on a page that hasn't scrolled, lighter than the page.
  The bar had a hairline at its foot, which the fade replaces.
- Bar buttons are `Stack.Toolbar` items, in the tabs' glass: back at the left;
  at the right ✓ (Save or Add), and before it a ••• menu with what is done
  rarely, Delete among it. A page has no red button at its end. ✓ is filled
  (`variant="prominent"`) only while it can be pressed. With nothing to
  save it is plain glass like Back, its check in the secondary colour: a
  filled grey disc read as a button held down.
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
  the system's back button.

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

Something small that only shows (a day's numbers, a
workout) is a sheet instead, with `useShortSheetScreenOptions`: a form sheet as tall
as its content (react-native-screens' `fitToContents` detent), with a grabber
and a native title bar holding ✕ on the left. iOS sizes it to the scroll
view's content, which starts under the title bar, so the screen spreads
`useShortSheetScrollProps()` onto its scroll view: padding for the title bar,
and a height limit of 85% of the screen, past which the sheet stops growing
and the list scrolls. Under the content iOS leaves the home indicator's
strip, and that is the bottom margin. `fitToContents` can't be combined
with the half and full detents.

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
- A title too wide for the room beside the calendar's buttons shrinks to fit
  ("Dec 2026 – Jan 2027"). Left wider, iOS folds the buttons into a menu.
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

### Tasks implementation

- Layout: `apps/native/app/(tabs)/(tasks)/_layout.tsx`
- Screen: `apps/native/app/(tabs)/(tasks)/index.tsx`. The header's + opens
  the composer, a card on the keyboard that the screen keeps mounted
  ([mobile-task-editor.md](./mobile-task-editor.md#the-composer)). A new
  task belongs to the list on screen: no dates from Inbox, today's date
  from Today, tomorrow's from Upcoming, the tag from a tag's list.
- Upcoming is every task still to do whose day is after today, under a
  heading per day ("Tomorrow", "Fri, Dec 4"), soonest first. A task's day
  is its start. A task with a due date and no start is on its due day, as
  Things and Reminders show deadlines, and its row says "Due …". A task
  with both is on its start only, where it gets done, and its row shows
  the due date as well: listed twice, it would count twice and tick off
  from two places. In a day, tasks with no time come first (those that
  start, then those due), and the rest follow by time. "Nothing planned
  or due after today." shows only when no task is dated after today. The
  rule is `upcomingSections` in
  `apps/native/components/tasks/upcoming-tasks.ts`.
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
    they are not displayed instead. Tried again once tasks opened as
    pushed pages: the chips answered 3 to 54 ms after a native tab
    switch (against 60 to 122), but a task's page started its slide 50 to
    60 ms later (touch to `transitionStart` 103 to 137 ms, against 55 to
    72). A push moves every native view of the screen under it into the
    transition's container, and UIKit walks each one
    (`_didMoveFromWindow:toWindow:`), so every row built ahead costs every
    push.
  - A hidden list's tasks and rows are deferred values, and so are the
    tasks being ticked: a change reaches the list showing first, and the
    hidden ones when React is idle. A tick commits 15 to 23 ms after the
    touch, and the circle, the strike-through and the Undo notice are in
    the first frame after the finger lifts. After
    launch the hidden lists are first built one at a time, each on an idle
    callback, so the first rows and the first touches don't wait for them.
  - Each list's box sets `collapsable={false}`. Without it React Native
    leaves the box out while it has no style, and showing a list moves every
    row to another parent, which takes a few frames.
  - Showing or hiding a list changes one prop of its rows' component
    (`TaskRows`), `isShown`, and `TaskRow` is memoized, so no row renders
    again then. The screen passes mutation functions, not mutation objects,
    which are new on every render. From the tap to the end of React's
    commit a chip takes about 7 ms.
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
  VoiceOver on, which also announces it. The next completion replaces it.
  Undo inside the beat stops the write. After it, Undo marks the task not
  done and sends the `updatedAt` it had before it
  was completed, which the server stores in place of the time of the Undo.
  The Inbox lists the newest update first, so the task returns to where it
  was, not to the top. Marking a done task not done from a Done section is
  an edit like any other and is stamped now. Delete asks first and has no
  undo. While the notice shows, the list has its height more room at the
  bottom, so the last row can be scrolled out from under it.
- Tags: "Tags" in the header's ⋯ menu is a submenu, "New tag" and one item
  per tag, which push the `/tag/new` and `/tag/<id>` pages
  (`apps/native/components/tags/tag-editor.tsx`), built as a task's page
  is: the icon and the name as the heading, then Color and Icon; ✓ saves,
  Delete tag is in •••, and Back asks before unsaved changes go. It was a
  sheet with ✕ and ✓, the one editor that wasn't a page. The name takes
  no autocorrect, spell-check or suggestions: a tag's name is the user's
  own word, and without them the keyboard has no strip over its keys.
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
    header's right button is Done, and Search, ⋯ and New task are gone.
    Done is a plain bar button, as the bar's others are: as a filled pill on
    the left it was the loudest thing in the header.
  - The header's left button is Select All, which picks every task of the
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
    done, each with the `updatedAt` it had. If a write fails the notice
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
- `FormDestructiveButton`: a card that is one centred red button: Sign
  out at the foot of Settings. A page's Delete is
  in its ••• menu instead.
- `FormRow`: a label on the left, controls on the right, 52pt tall or more.
  Its children render under the row: a `FormDrawer` for each picker the row
  opens. The row is clipped, so a picker is uncovered as its row grows.
- `FormChip`: a value in a pill, dark while its picker is open. `FormMenu` is
  a chip that opens a native menu; an option with a `color` shows it as a dot.
  `FormStepper` is a whole number with minus and plus. `FormWeekdays` is the
  days of the week as seven circles. All are filled with `VALUE_FILL`: the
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
    its turn is built then, as before.
  - Its menus (`FormMenu`, `ChoiceMenu`) wait for the same turn, ahead of
    the drawers; until then the chip shows alone, and the swap can't be
    seen. A SwiftUI menu is slow to build and lay out the first time in a
    launch, and built with the page, the menus held the first task or event
    page of a launch 35 to 55 ms longer before it slid in. Warming one up
    out of sight at launch didn't help; only building them later did.
    Outside a form (Settings) a menu is built at once.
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
  - Includes the time gutter and the strip of days. The gutter's hour
    labels are 11pt, in the muted text colour in light (5.4:1 on the
    background) and 70% of the text colour in dark (7.5:1); at 10pt in the
    muted colour, 5.4:1 in dark too, they read small and dim beside the
    blocks. It opens the event,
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
  "December 2026", "Nov – Dec 2026"). There are no previous and next buttons;
  a swipe pages, and VoiceOver pages from a day header. Today slides when
  today is the next page and jumps otherwise. `go-to-date.tsx` is a form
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
  review…"), and before a word too long for a line of its own. iOS does
  neither by itself: it cuts the last line mid-word and breaks a long word
  anywhere across two lines, with no hyphen ("Farme / rs"). So the title is
  laid out with one line more than it may take, out of sight, and words go
  from its end until what is left fits (`BlockTitle`; `wholeWordsThatFit`
  in `block-fit.ts` reads the lines iOS reports). The first draw of a
  title that needs cutting is a frame behind.
  In a narrow block a word of six letters or more carries soft hyphens
  between its syllables (`hyphenate` in `block-fit.ts`), from TeX's
  American English patterns (Liang's, as browsers use; the `hyphen`
  package, about 96 KB of bytecode and 9 µs a title in Hermes, its
  patterns read on first use in about 3 ms): "Quar-ter-ly", "plan-ning",
  "Farm-ers", and "Standup" not at all. A list of rules of our own broke
  "plann-ing" and "Stan-dup". iOS's own hyphenation
  (`NSParagraphStyle.hyphenationFactor`) isn't reachable from React
  Native's `Text` on iOS (only Android has `android_hyphenationFrequency`).
  iOS doesn't choose a soft hyphen to break a word too long for a line:
  it breaks after as many letters as fit and only draws the hyphen there
  ("plann- / ing"). So the first word it broke so is given a break of our
  own at its last soft hyphen before that point, a hyphen and a
  zero-width space ("plan- / ning"), and the title is laid out again,
  until no word is left broken that way (`breakAtSoftHyphen`). A line
  ending at a soft hyphen or at such a break ends at a drawn hyphen. As in
  a book, a word that would fit the next line may be broken too where the
  line it starts on has room for a syllable ("tag fil- / ter"). A wider
  block's title takes them too once its first word is too long for a
  line, as it can be with larger text beside a "+N" tile ("Refac- /
  tor").
  VoiceOver reads the block's label, which has none. A word broken at a
  hyphen counts as whole. A first word with no break that fits a line is
  cut on one line ("Stand…"); it was broken anywhere ("Ro / ad / ma / p").
  Where that line holds fewer than six of its letters, so the ellipsis
  would leave a stub ("R…", "Sta…" in a lane inside a lane in the week,
  22–30pt wide; `isStub`), the block draws no title, only its colour and
  bar. A tap opens it as any block, and VoiceOver reads its label. Sending
  such blocks to the group's "+N" was the other choice; it hides that the
  hour is taken, and the lane is a block inside another, not a column a
  "+N" stands for. Where no word fits before the ellipsis, iOS ends the
  last line itself ("sync eng…").
  Rules without a dictionary get some words wrong ("Stan-dup"), and still
  read. A hyphenation dictionary would add a package and its pattern data
  for words these rules mostly get right.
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
  (`title-pin.ts`). `PinnedText` moves it with one transform from a worklet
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
  each on an iPhone 17, which holds six or seven letters a line. Three
  side by side are about 35pt, which holds two letters and the ellipsis
  ("Lu…"): a start time is no shorter, and says what the block's place
  already does. A block under 32pt (four side by side) is its colour alone,
  with no text; VoiceOver still reads it, and a tap opens it. Not built: one
  target that lists the events of such a group. It would have to hide
  events behind a count to make room for itself.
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
    another 300 ms). A turn with no speed to carry (Today, a day header's page
    action, a block held at an edge) eases out over 300 ms instead
    (`TURN_TIMING`): the spring from rest moved 3% of a page in its first
    frame and 10% by the second, so the page seemed to wait before it went. Don't make a page turn set state that the columns read:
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
    Opening a day: the grid has one tap gesture, which finds the day from
    where the touch is, and the lit day is an animated view moved to it,
    so the day lights up on the UI thread while React is still drawing
    the day view. The day view's grid stays built under the Month view
    (`calendar.tsx`), with no day columns (`useDayPager`'s `drawn`), so a
    tap draws three columns and not the whole grid, and the grid keeps its
    scroll. The month leaves with a custom `exiting` animation
    (`zoomIntoDay`), which Reanimated runs when React removes it, in the
    commit that draws the columns. Measured on the iPhone 17e simulator
    with release JavaScript, a native tab switch reading 371 to 432 ms:
    the day lights up at 381 to 433 ms, and the day view starts to show at
    516 to 600 ms, where it was a cut at 570 to 608 ms with nothing before
    it. React commits the columns about 50 ms after the tap; the rest is
    iOS building their views.
    In this view `useGoogleEvents` takes five
    months of windows (`useMonthWindows`): one request per shown calendar
    and month, of which the day view has usually loaded one or two, and
    one more per calendar for each month turned. On the iPhone 17e
    simulator with release JavaScript, the month is drawn 23 ms after the
    menu's choice arrives and the four months beside it by 100 ms.
  - `day-items.ts` sorts every loaded event, task and workout under its days
    once. `day-column.tsx` is one day's header and column; each
    is memoized and takes its day as a `YYYY-MM-DD` string, so a page turn
    redraws none of them. Keep their props stable (`useCallback`, the same
    array from the by-day maps). The hour lines are not a column's: `HourLines` draws
    them once behind the strip, since they are the same on every day and
    don't move with a page. Drawn by each column they were 360 views with
    the pages either side, and the draw that follows a view switch ended
    10 to 30 ms later.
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

- **The list (`index.tsx`)** has the account at the top, then Appearance, a
  Connections group with a row per plugin, and AI agents. Each row shows its
  state on the right: the appearance, "2 accounts", "Connected", "Not
  connected", or how many AI apps are connected. A plugin row shows a warning
  mark with "Reconnect" when an account needs reconnecting, and with "Not
  syncing" when this phone's last sync sent nothing.
- **Pages:** `account.tsx`, `appearance.tsx`, `agents.tsx`, and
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
