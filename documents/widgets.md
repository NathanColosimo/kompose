# Widgets

The iOS Home Screen widgets and the Lock Screen's "Kompose · Now" card are
native SwiftUI in a WidgetKit extension (`apps/native/targets/widget`), built
by [`@bacons/apple-targets`](https://github.com/EvanBacon/expo-apple-targets).
This note holds what that code and `packages/api/src/routers/widgets` don't
say. There are no Lock Screen or StandBy widgets, and nothing on Android.

## The snapshot

- **The server decides, the widget draws.** Swift can't run the apps'
  TypeScript rules, so `widgets.snapshot` answers with values that are ready
  to draw: a task's section, a block's colour, the days it touches. A rule
  the snapshot needs lives in the lowest package the API can import
  (`@kompose/state` depends on `@kompose/api`, so not there), and the apps
  import it from the same place. Which days an item touches is the
  exception: the web and the iPhone calendars each keep their own code for
  it, and the snapshot has a third.
- **Google never fails it.** An account or a calendar that can't be read is
  left out and logged as `WIDGET_SNAPSHOT_READ_FAILED`; the tasks and the
  other calendars still come. The answer doesn't say what was left out.
- **A read of Google gets 6 seconds.** A calendar's events are read after
  its account's calendar list, and the widget gives up on the whole snapshot
  after 15.
- **A declined invitation is left out.** The apps strike it through; a
  widget has no room for what isn't happening.
- **`calendars: null` is every calendar** of every linked Google account,
  the apps' default before a choice is saved. `[]` is none.

## How a widget gets its data

- **The widget fetches for itself.** Each timeline reload calls
  `widgets.snapshot`. The app never writes widget data, so a widget is as
  fresh after a week without the app as after a minute.
- **The app shares only its session:** one Keychain item (server, cookie,
  visible calendars) in the App Group. `lib/widgets.ts` writes it and
  `KomposeSession.swift` reads it, so the service, key and group in the two
  files must match.
- **Every write of it reloads the widgets,** and one is made each time the
  app goes to the background. That is how a change made in the app reaches
  the Home Screen.
- **Offline, a widget shows the last snapshot it saved, if it is from
  today.** Yesterday's would show the wrong day's tasks as today's.

## Timelines

- **Keep a timeline small.** WidgetKit refuses one whose archive passes
  about 10 MB (`too large timeline archive` in the device log, and the
  widget stays a grey placeholder). It draws every entry once for each size
  on the Home Screen, so an entry a minute fails. Text that counts down and
  the progress bar are system views that update themselves.
- **WidgetKit reloads every Kompose widget at once,** so `SnapshotStore`
  shares one request between them.

## Buttons

- **A small widget is one tap target.** Only its buttons and the widget as
  a whole do something.
- **A widget can't show an error.** A button whose request fails goes back
  to how it was on the next reload.
- **A button that changes a repeating task changes that occurrence only.**
- The links the widgets open are listed in
  [mobile.md](./mobile.md#links).

## Live Activity

- **Only the app may start a Live Activity.** The pin and the card's two
  buttons are `LiveActivityIntent`s, which iOS runs in the app's process, so
  they, the session reader and the API client are in `_shared/`, compiled
  into both the app and the extension.
- **Nothing ends the card when its block does,** and it starts only from
  the pin: both need a push from the server, which doesn't exist. After the
  end it reads "Time's up" until it is swiped away or iOS removes it.
- **Only the card's own buttons change it.** Done and +15m on the Now
  widget run in the extension and can't reach it, and it doesn't follow a
  task moved in the app. Signing out doesn't end it: its title stays until
  it is swiped away, and its buttons fail.
- **The Dynamic Island isn't designed for.** ActivityKit requires content
  there, so it gets the block's dot and a countdown.
- **Don't put `fixedSize()` on text the system updates** (the time left).
  It takes all the width it is offered, so the card gets an endless width:
  the Lock Screen then draws nothing, or its renderer crashes.

## Building, testing and releasing

- **Run `bunx expo prebuild -p ios`** after changing
  `expo-target.config.js` or `app.json`, or adding or removing a file under
  `_shared/`.
- **The widget gallery draws `Data/Sample.swift`,** not the user's data.
- **Logs:** the extension's are in the device log under `KomposeWidgets`,
  WidgetKit's own under `chronod`.
- **On a simulator, a widget tapped by a script keeps its old picture,**
  with the tapped button dimmed, until the next touch. Apple's Reminders
  widget does the same. Check the result after swiping the page away and
  back.
- **A missing Lock Screen card** is drawn by `WidgetRenderer_Activities`:
  look for that process's crash report in `~/Library/Logs/DiagnosticReports`.
- **A change to the widgets ships in a new binary.**
  `fingerprint.config.js` lists `targets/`, because the plugin tells the
  fingerprint only about each target's config file.
- **The extension is a second bundle ID with the app's App Group.** Both
  need the one-time credentials run in [ci-cd.md](./ci-cd.md#one-time-setup).
