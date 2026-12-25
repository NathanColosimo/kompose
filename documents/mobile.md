# Mobile app (Expo / React Native)

`apps/native` is the iPhone and iPad app, which also runs on Android
([below](#android)). This note holds what its code and comments
don't say: rules for new code, what was tried and dropped, and limits that
are deliberate. Why an odd piece of code is the way it is, is in the
comment on it; read that before simplifying it. The task and event pages
and their composers have
[mobile-task-editor.md](./mobile-task-editor.md) and
[mobile-event-editor.md](./mobile-event-editor.md).

## Architecture

- **Online-first:** no SQLite or offline sync yet; everything goes through
  `/api/rpc`, with the shared state of `packages/state`
  ([state.md](./state.md)).
- **Styling:** Uniwind + Tailwind CSS v4, on Uniwind's default `rem` base
  (16px) with no NativeWind polyfill. Tokens, fonts and theme switching are
  in [mobile-theme.md](./mobile-theme.md).
- **Small primitives** in `components/ui/` came from
  [BNA UI](https://ui.ahmedbna.com/docs/components). Check there before
  hand-rolling one (`bunx bna-ui add <name> --bun -y`).
- **What opens over a screen is native:** a pushed page, a short sheet, a
  native menu, or `Alert`, not a view the app draws. The app draws two
  itself: the calendar's slot chooser (see "Calendar tab"), and Android's
  questions (`lib/alert.android.tsx`), whose own dialog holds three answers
  at most.
- **Do not use `SafeAreaView`.** A screen's scroll view sets
  `contentInsetAdjustmentBehavior="automatic"`, and header controls are
  `Stack.Toolbar` items. `FormScroll` sets its own insets, on purpose.

## Navigation and pages

- **Only one screen may answer `/`.** Tasks is `/`, the calendar
  `/calendar`, Settings and its pages `/settings/…`. A group in parentheses
  adds nothing to the address, so when all three tabs had an `index.tsx`,
  `/` matched them all and a link to the app opened the calendar.
- **A screen returns its scroll view first,** its toolbar and anything
  drawn over it after: the tab bar shrinks on scroll only for a scroll view
  that is the screen's first child.
- **A tab's bar has room for its title and three buttons.** Given a fourth,
  iOS folds the buttons into a menu.
- **A native bar button has an action or a menu, not both,** so the
  calendar's + has no long-press menu.

### Pages, sheets and menus

- **An editor or a long list is a page pushed on the root stack**
  (`usePageScreenOptions`), never a tall sheet. A sheet that tall takes the
  whole screen without using it, its swipe down fights the form's scroll,
  and a scrolling list in one takes the swipe that should close it.
- **A pushed page's bar has no background on iOS; `ScrolledBar` draws it**
  from the scroll offset, so a page that isn't a `FormScroll` renders one
  after its scroll view. iOS's own scroll edge effect is off for these
  pages: the soft one left a title's words showing between the buttons and
  behind the clock, and the hard one draws a band, lighter than the page, on
  a page that hasn't scrolled. Android's bar is solid, and the page starts
  below it (`lib/page-bar.android.ts`).
- **Saves are optimistic.** ✓ closes the page at once, and a failed write
  rolls back and shows the app's error alert. Nothing holds a page open to
  wait for a save.
- **Something small that only shows is a short sheet**
  (`useShortSheetScreenOptions`), a short choice is a native menu, and a
  question is an `Alert` from `lib/alert`, never React Native's own.

### Opening a page fast

A press that opens a page builds it as the finger comes down
(`lib/page-prefetch.ts`), so the push only slides it in.

- **A push reuses a built page of the same route and hands it the pushed
  params.** A dynamic route reuses only a page built for the same path, so a
  press-in on one task doesn't serve a push of another. A route that is
  built early starts again from what it is pushed with (`app/task/[id].tsx`
  keys its editor by the task), or reads what it shows from an atom the
  press-in sets (`eventEditorDraftAtom`).
- **The task composer builds its full page once, after the keyboard is up.**
  Built on ⤢ instead, the first one's ~140 ms of main-thread work froze the
  keyboard and caret, then dropped the keyboard in one frame. Kept for that
  freeze: it saves only ~30 ms of the wait.
- Dropped, for the code each took. Both helped only the first page of a
  launch:
  - a warm-up after launch that mounted one text field, text view and menu
    out of sight (a first New task answered at 635 to 660 ms with it, 675
    to 775 without);
  - a form's menus built after its page had slid in (35 to 55 ms).

### Links

Every address works as a `kompose://` link, and any app can open one. So a
route leaves out a param that isn't what it should be, and a link that
arrives while an editor is open is dropped
(`components/tasks/open-editor.ts`).

The Home Screen widgets' buttons open these. The Tasks screen reads them
from its route params and clears them:

| Link | Does |
|------|------|
| `kompose:///(tasks)?view=today` | Shows the Today list, closing a search |
| `kompose:///(tasks)?compose=task&tag=<id>&start=<instant>` | Opens the composer for a task today. `tag` and `start` are optional |
| `kompose:///(tasks)?compose=inbox` | Opens the composer for a task with no date |
| `kompose:///(tasks)?compose=<text>` | Opens the composer with that text typed, and no date. Any value but `task` and `inbox` is text |
| `kompose:///calendar?date=YYYY-MM-DD` | Shows that day on the calendar |

### iPad workspace

- **Laid out by the window's width, never the device.** From 700 pt
  (`WORKSPACE_MIN_WIDTH`) the tabs give way to the workspace. Every workspace
  change is gated on that width or on a workspace column
  (`useWorkspaceRole`), so nothing changes the phone's layout.
- **Crossing 700 pt remounts the screens:** the tabs' layout swaps its
  navigator. The list picked survives, in an atom; a search ends, since its
  field is drawn afresh, empty.
- **Shared screens size to their column** (`usePaneSize`), not the window.
- **The sidebar is beside the calendar while the calendar keeps 540 pt.**
  Narrower, it is drawn over the calendar and starts hidden, as iPadOS draws
  a sidebar in a narrow window. Each place keeps its own choice.
- **Hidden beside the calendar, the sidebar's slide waits 120 ms:** the
  calendar laying out wider under it took the slide's first 130 ms.
- **Header buttons are drawn once the window's width has held still for
  50 ms.** Set during a resize, iOS folds them into one "•••" and keeps them
  folded.
- **The View button needs a calendar 800 pt wide.** Narrower it would fold
  the bar into "•••", so the views stay in ⋯ as on the phone.
- **Views are the phone's**, and the workspace opens on Week.
- **Today is in the bar**, as there is no tab bar. Where the bar has no room
  for it, the phone's round button shows in the calendar's corner.
- **Inspector.** Root pages open in a column at the right.
  - Every new root page must be listed in `INSPECTED`, or it covers the
    workspace. A page opened while one is open takes its place, unless the
    open page opens it itself; then it stacks.
  - "Discard changes?" goes through `usePreventRemove`, in the inspector
    and on Android: on an iPhone it would take over iOS's own Back, which
    slides back without waiting for JavaScript. A dev build runs its
    callback twice (React re-runs expo-router's reducer); a Release build
    asks once.
  - An event's draft is a global atom set before the push, so an event page
    in the inspector holds its own event. Otherwise another event's press
    replaced it under "Discard changes?".
  - The root stack is a different navigator on each side of 700 pt, so an
    open page is drawn afresh when the window crosses it, and its unsaved
    changes are lost.
  - A page built on press-in (`prefetchPage`) is built in the inspector only
    where it would stack; one that replaces is drawn in another place.
  - A form builds its pickers once the column has slid in: built during the
    slide, they held it.
- **Block menus.** On a phone a block held and let go where it was is lifted
  with its handles. In the workspace that opens iOS's menu, so the menu has
  Resize to get there. It opens from code out of a 1 pt strip beside the
  view (`menuPlace`): iOS centres a button's menu on the view it opens from.

## Forms

`apps/native/components/form/form.tsx` holds what an editor page is built
from. Settings pages are made of the same `FormSection` cards.

- **A value that can't be saved can't be entered:** numbers are steppers
  and choices are native menus.
- A picker opens inside its row, in a `FormDrawer`, not in a sheet.
- The file's odd parts (its own scroll insets, drawers built while closed
  and one at a time, the hidden copy that sizes a text field, no
  `autoFocus`) each fix something that was measured. The comment on each
  says what.

### Picking a day

`DayPicker` (`components/form/day-picker.tsx`) is the one calendar a day is
picked from, in forms and in sheets. It replaced SwiftUI's graphical
`DatePicker`, which always draws some day as chosen (an unset date had to
be set to today for its calendar to open) and is set in the system font.

## Tasks tab

### Lists are kept built

Building a screen of rows holds the app for 35 to 70 ms, so every list's
rows are built ahead and a chip only changes which list shows (`TaskList`
in `app/(tabs)/(tasks)/index.tsx`). What has to stay so:

- **No row renders when a chip is tapped.** `TaskRow` is memoized, and the
  screen passes it mutation functions, not mutation objects, which are new
  on every render.
- **One scroll view for every list, and the screen's first child.** A
  scroll view per list was tried, and the tab bar stopped shrinking.
- **A hidden list is out of the window, not only out of sight**
  (`OFF_SCREEN`, with `removeClippedSubviews`). Left see-through in the
  window, its rows made a pushed page start its slide 50 to 60 ms later.
  Not displayed (`display: none`), they were taken down, and a chip built
  them again on each tap.
- **All of it needs React Compiler to compile the screen and its lists.**
  It skips a whole component or hook that reads a ref while drawing, tests
  an optional chain in a comparison, or uses a name before its declaration.
  Then every row gets new handlers and draws again: 40 to 50 ms a chip. The
  calendar's day columns depend on it the same way.
- Tried and dropped: React's `<Activity mode="hidden">` (showing one lays
  its views out again and restarts its effects, so the rows came 50 to 150
  ms after the chip), and fading the rows in (it read as a blink).

### Rows

- Rows have `layout` and `exiting` animations and no `entering`: it would
  also run on the rows a list builds after it is shown.
- A tick is written after a beat of 100 ms (`useTaskTicks`). At 300 ms the
  list answered a third of a second after the check.
- The done circle (`components/ui/checkbox.tsx`) is a gesture-handler tap,
  not a `Pressable`: a `Pressable` stays pressed for React Native's 130 ms
  minimum, and a quick tap's check was drawn faint for three frames.
- Selecting several tasks changes a repeating task for this occurrence
  only, with no question per task. Each task is its own write: the API has
  no call for several.

### Search

Both tabs' search is `SearchHeader` (`components/ui/search-header.tsx`):
the app's own field in a bar item, not `Stack.SearchBar`. Placed `stacked`,
the native one cost a row above the chips; placed `integratedButton`, its ✕
closes the field without telling the app.

- "Schedule a task" does use the native field: on a page with no tab bar,
  iOS puts it at the foot of the screen.
- Event search asks the server (`events.list` with a `query`), one request
  per shown calendar. Google looks for the typed text as a whole, so two
  words find only events with those two words together.
- Its window is whole months, 12 before this month to 12 after, the same
  all month, so the server's cached copy answers every search after the
  first.

## Calendar tab

### Views

- **Today is a round button beside the tab bar** (`today-button.tsx`). As a
  header button it was the fourth, and iOS folded the + into a menu on a
  402pt phone. As a pill over the calendar, it sat on the titles of the
  blocks under it.
- **The week is the screen's own `isWeek`,** not the day count atom: that
  atom is shared with the web, whose default is 7. The view, the week and
  the hour height last until the app is closed, and aren't saved.
- **The day grid stays mounted under the Agenda and the Month view,**
  see-through, with only its page in view drawn. Taking it down held the
  app 45 to 60 ms, and coming back drew the grid 35 to 41 ms after the
  choice; kept, the days commit at 9 ms.
- **The Event / Task chooser on an empty slot is the app's own drawing**
  (`slot-chooser.tsx`), not an action sheet: iOS runs an action sheet's
  choice only after the sheet has closed, which left the calendar bare for
  about 400 ms before the editor came.
- **In the Month view a day's accessibility element is its number,** not
  its cell. A week's row keeps its whole height in the layout while it is
  drawn small over an open list, so an element the size of the cell was a
  week tall, and a press on it (VoiceOver's, or a test tool's) landed a
  week or two later.

### Paging

`day-strip.tsx` is the pager: a drag moves one strip of days on the UI
thread, and React draws the next neighbours only once it has landed.

- **A page turn draws no day again.** A day's header and column are
  memoized and take their day as a `YYYY-MM-DD` string; keep their props
  stable. Don't make a turn set state that they read: a redraw before the
  strip moved is what made paging slow.

### Blocks

`calendar-blocks.tsx` draws a block, and `block-fit.ts` decides what fits
it; its tests hold the cases.

- **A title keeps its words whole** (`BlockTitle`). Left to itself iOS
  cuts the last line mid-word and breaks a long word anywhere, with no
  hyphen. So:
  - words go from the title's end until what is left fits;
  - a long word breaks at a soft hyphen ("Quar-", "terly"), and a word cut
    there counts as whole;
  - a first word too long for its line, with no break that fits, is cut on
    one line ("Stan…");
  - where that leaves fewer than six letters ("R…", `isStub`), the block
    draws no title, only its colour;
  - where no word fits before the ellipsis, iOS ends the line itself.
- Tried and dropped for titles:
  - hyphenation rules of our own: they broke "plann-ing" and "Stan-dup".
    The breaks are the `hyphen` package's TeX patterns;
  - iOS's own hyphenation (`NSParagraphStyle.hyphenationFactor`): React
    Native's `Text` can't reach it;
  - each title stepped down in size until its longest word fits: a day's
    titles at three sizes read as three kinds of thing.
- **Blocks are laid out in JavaScript,** because which text fits a block
  depends on its height. That is too slow to redo on each frame of a pinch,
  so a pinch sets one transform on the laid-out grid, and on release the
  screen draws a new `TimeGrid` (a new `key`) at the new hour height.
- **Blocks that overlap sit side by side in lanes** (`stacks: false` in the
  shared collision layout), never one over another. One that finds every
  lane taken is hidden behind the last lane's block and counted on its
  "+N". A hidden block can't be dragged from the grid; its editor moves it.
- Tried and dropped for busy times:
  - stacking a block that starts inside another over it, indented, as the
    web does: in a narrow day the long block showed only an edge, and the
    lanes inside it were too narrow to read;
  - a "+N" tile beside the drawn columns: it took its width from every
    block of the group;
  - lanes kept for the blocks that covered the most time: they left short
    blocks as a "+N" alone in an empty half hour.
- **"+N" opens a native menu** (`more-menu.tsx`). A list the app drew opened
  100 to 220 ms sooner, and was dropped for the code it took: the tap is
  rare.
- Not built: carrying an all-day bar in the lane it would land in. Lanes
  are laid out again when the item is saved, so a preview would lay the
  whole row out on every step of a drag.

## Settings

- `connections/[plugin].tsx` draws any plugin from `@kompose/plugins`. What
  the phone knows about each one is a table keyed by plugin ID,
  `pluginSettings` in `components/settings/plugin-settings.ts`. A new
  plugin adds a row there.

## Auth + RPC

- **oRPC requests attach the Better Auth cookie from SecureStore by hand
  and use `credentials: "omit"`,** so iOS's own cookie handling doesn't
  interfere with the session on `/api/rpc`.
- **Only `/get-session` extends a session.** Sessions last 60 days and
  slide forward at most once a day. The Expo client saves cookies from
  Better Auth responses but not from `/api/rpc`, so `/api/rpc` reads the
  session with `disableRefresh`. Otherwise an RPC call extends the session
  on the server while the app's saved cookie keeps its old expiry, and the
  app signs out.
- **A session check that fails isn't a sign-out.** The app opens on the
  session saved on the phone, and a network error while checking keeps the
  signed-in state. Only a missing or expired session signs the app out.
- **Each change of user, including sign-out, starts a new query client
  and Jotai store.** Resetting queries leaves unmounted atoms holding their
  last result, and a failed save can still roll back into the old client
  after sign-out.

## Running locally

1. Copy `apps/native/.env.example` to `apps/native/.env`. It holds the
   local value, `EXPO_PUBLIC_SERVER_URL=https://local.kompose.dev`. That
   hostname is Portless on the Mac, so it works in the simulator; a
   physical device needs a URL it can resolve and trusts.
2. Start the Portless proxy once (`bun run portless:proxy`), then the server
   that serves `/api/rpc`: `bun run dev:web`.
3. Start Metro: `bun run dev:native`.
4. Build and run the dev client: `bun run --cwd apps/native ios`. The app
   uses a development client, not Expo Go.

- After route-resolution problems, restart Metro. Use `bunx expo start
  --clear` from `apps/native` only for a stale Metro cache: clearing it on
  every start makes startup slower.
- If Google OAuth fails in the simulator, keep the server hostname the same
  through the whole flow.

## Android

The app isn't released on Android yet: CI builds and ships iOS only.

- **A part that differs is an `.android.tsx` file next to the iOS one,**
  not a `Platform.OS` branch in shared code. Its exports are typed
  `typeof Ios.X`, so the two take the same props, except where iOS's is
  React Native's own.
  The two need the same extension: given `x.ts` and `x.android.tsx`, Metro
  takes `x.ts` on Android too.
- **`@expo/ui/swift-ui` crashes a screen on Android,** so import it only in
  a file that has an `.android.tsx` next to it.
- **A text field is `components/ui/text-input`'s,** not React Native's:
  on Android that one hides the words you select, or is teal.
- **Hide a view from screen readers with `aria-hidden`.**
  `accessibilityElementsHidden` hides it from VoiceOver only: TalkBack still
  reads it.
- **A tablet gets the phone's layout.** The iPad's workspace
  (`useIsWorkspace`) hasn't been built for Android.
- **`apps/native/android-patches/expo-router@58.1.1.patch`** gives a header
  menu's chosen row and its Delete the app's colours, leaves a menu's shadow
  its room, and fades a disabled header button. expo-router has a prop for
  each of the menu's other colours, but takes the chosen row's from the
  phone's wallpaper and Delete's from Material, and it draws a disabled button
  as an enabled one. Make the patch again when you update the router:
  `lib/patches.test.ts` fails until you do. 59.0.6 fades a disabled button by
  itself.
- **`apps/native/android-patches/expo-updates@58.0.24.patch`** closes the app
  after an error React Native can't go on from, as React Native does by itself.
  expo-updates drops every such error from ten seconds after the start, and
  the app stayed on a blank page until you closed it. Expo 59 does this by
  itself, so the patch goes away with that update.
- **A patch only Android needs goes in `apps/native/android-patches/`:**
  `bun patch --commit <package> --patches-dir apps/native/android-patches`.
  Without the flag it lands in `patches/`, which costs the iPhone app a new
  App Store build. Android's own fingerprint doesn't change with a patch: it
  knows a package by its name and version. Nothing uses it yet; once Android
  gets updates over the air, a changed Kotlin patch needs a new build.
- **Judge it on a release build.** The debug build on an emulator took 3.4 s
  to show the Undo notice, about as long as the notice stays.
- **To reach a local server,** run `adb reverse tcp:<port> tcp:<port>` after
  each start of the emulator. A release build refuses plain `http`.

## Apple Health

The app reads HealthKit and sends each day's nutrition totals to the
server. What is sent and when is in
[plugins.md](./plugins.md#apple-health-on-the-iphone).

- **`app.json`** has the HealthKit entitlement and two purpose strings.
  `NSHealthUpdateUsageDescription` is never shown, because the app asks to
  read only, but App Store Connect rejects a binary that has the
  entitlement without it (ITMS-90683). All three change the app's
  fingerprint, so they ship in a new binary.
- **To test in the simulator:** open the Health app, Browse, Nutrition,
  pick a type such as Protein, and Add Data. The simulator can't show
  another app as the source, and has no background delivery.

## Task parser

The app parses quick-add text ("call mom tomorrow 3pm for 20m #home") with
the same model as the web's command bar
([command-bar.md](./command-bar.md#create-task)), on the phone, with no
network (`hooks/use-magic-task.ts`).

- **The model's math is C** (`packages/task-parser/src/model/kernel.c`),
  shared with the web, which compiles it to WebAssembly
  (`scripts/build-kernel.ts`). Hermes has no WebAssembly, so a local Expo
  module (`modules/task-parser-kernel`) compiles the same file into the app:
  its `kernel.c` for each platform includes it, and `fingerprint.config.js`
  lists it so a change ships in a new binary. The same math in TypeScript
  took 240 to 650 ms a parse in Hermes; in C it runs on every change with no
  debounce.
- **Every build gives the same results bit for bit.** Only the int8 dot
  product differs by target (WebAssembly's relaxed or plain SIMD, NEON's
  `sdot` on chips that have it, from the A13 on, NEON int16 products on the
  others), and it sums integers exactly. The float steps are the same code,
  with fused multiply-adds off.
- **The weights** (`packages/task-parser/task-parser.bin`, 14 MB, Git LFS)
  are a Metro asset. Run `git lfs pull` before a local build, or Metro
  bundles the pointer file and `useMagicTask` reports `off`. It reports
  `off` too in a development build made before the module existed, and on a
  32-bit Android phone.

## Production releases

See [ci-cd.md](./ci-cd.md) for fingerprint-based OTA updates, native builds,
submission, and production environment configuration.
