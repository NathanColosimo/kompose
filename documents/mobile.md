# Mobile app (Expo / React Native)

`apps/native` is the iPhone app. This note holds what its code and comments
don't say: rules for new code, what was tried and dropped, and limits that
are deliberate. Why an odd piece of code is the way it is, is in the
comment on it; read that before simplifying it. The task and event pages
and their composers have
[mobile-task-editor.md](./mobile-task-editor.md) and
[mobile-event-editor.md](./mobile-event-editor.md).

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


What opens over a screen is native: a pushed page, a short sheet, a native
menu, or `Alert`, not a view the app draws. The one chooser the app draws
itself is the calendar's slot chooser (see "Calendar tab").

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
- **A pushed page's bar has no background; `ScrolledBar` draws it** from
  the scroll offset, so a page that isn't a `FormScroll` renders one after
  its scroll view. iOS's own scroll edge effect is off for these pages: the
  soft one left a title's words showing between the buttons and behind the
  clock, and the hard one draws a band, lighter than the page, on a page
  that hasn't scrolled.
- **Saves are optimistic.** ✓ closes the page at once, and a failed write
  rolls back and shows the app's error alert. Nothing holds a page open to
  wait for a save.
- **Something small that only shows is a short sheet**
  (`useShortSheetScreenOptions`), a short choice is a native menu, and a
  question is a native `Alert` (`lib/scope-alert.ts`).

### Opening a page fast

A press that opens a page builds it as the finger comes down
(`lib/page-prefetch.ts`), so the push only slides it in.

- **A push reuses a built page of the same route whatever its params.** So
  a route that is built early starts again from what it is pushed with
  (`app/task/[id].tsx` keys its editor by the task), or reads what it shows
  from an atom the press-in sets (`eventEditorDraftAtom`).
- Dropped, for the code each took. All three helped only the first page of
  a launch:
  - a warm-up after launch that mounted one text field, text view and menu
    out of sight (a first New task answered at 635 to 660 ms with it, 675
    to 775 without);
  - the New task page kept built while the composer was open (46 ms on the
    first ⤢);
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
| `kompose:///(calendar)?date=YYYY-MM-DD` | Shows that day on the calendar. `app/+native-intent.ts` sends it to `/calendar?date=…` |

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
- Pull-to-refresh waits for its own requests to settle and restores the scroll position. Background fetches do not control its spinner or scroll restoration.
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
- **"+N" opens a native menu** (`MoreMenu` in `more-blocks.tsx`). A list
  the app drew opened 100 to 220 ms sooner, and was dropped for the code it
  took: the tap is rare.
- Not built: carrying an all-day bar in the lane it would land in. Lanes
  are laid out again when the item is saved, so a preview would lay the
  whole row out on every step of a drag.

## Settings

- `connections/[plugin].tsx` draws any plugin from `@kompose/plugins`. What
  the phone knows about each one is a table keyed by plugin ID,
  `pluginSettings` in `components/settings/plugin-settings.ts`. A new
  plugin adds a row there.

## Auth + RPC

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

The app parses quick-add text ("call mom tomorrow 3pm for 20m #home") with
the same model as the web's command bar
([command-bar.md](./command-bar.md#create-task)), on the phone, with no
network (`hooks/use-magic-task.ts`).

- **The model's math is C** (`modules/task-parser-kernel`, a local Expo
  module), because Hermes has no WebAssembly. The same math in TypeScript
  took 240 to 650 ms a parse in Hermes. In C a parse takes 7 ms without
  tags and 18 ms with ten, so it runs on every change with no debounce.
- **The C gives the WebAssembly kernel's results bit for bit:** it repeats
  that kernel's float32 steps in the same order. `kernel.parity.test.ts`
  compiles it with Bun and checks.
- **The weights** (`packages/task-parser/task-parser.bin`, 14 MB, Git LFS)
  are a Metro asset. Run `git lfs pull` before a local build, or Metro
  bundles the pointer file and `useMagicTask` reports `off`. It reports
  `off` too in a development build made before the module existed.

## Production releases

See [ci-cd.md](./ci-cd.md) for fingerprint-based OTA updates, native builds,
submission, and production environment configuration.
