# Widgets

The iOS Home Screen widgets are native SwiftUI in a WidgetKit extension
(`apps/native/targets/widget`), built by
[`@bacons/apple-targets`](https://github.com/EvanBacon/expo-apple-targets).
This note holds what that code and `packages/api/src/routers/widgets` don't
say. There are no Lock Screen widgets, and nothing on Android.

## The snapshot

- **The server decides, the widget draws.** Swift can't run the apps'
  TypeScript rules, so `widgets.snapshot` answers with values that are ready
  to draw: a task's section, a block's colour. A rule the snapshot needs
  lives in the lowest package the API can import (`@kompose/state` depends
  on `@kompose/api`, so not there), and the apps import it from the same
  place.
- **Google never fails it.** An account or a calendar that can't be read is
  left out and logged as `WIDGET_SNAPSHOT_READ_FAILED`; the tasks and the
  other calendars still come. The answer doesn't say what was left out.

## How a widget gets its data

- **The widget fetches for itself.** Each timeline reload calls
  `widgets.snapshot`. The app never writes widget data, so a widget is as
  fresh after a week without the app as after a minute.
- **The app shares only its session,** in the App Group, and rewrites it
  each time it goes to the background. That write reloads the widgets, and
  it is how a change made in the app reaches the Home Screen.

## Timelines

- **Keep a timeline small.** WidgetKit refuses one whose archive passes
  about 10 MB (`too large timeline archive` in the device log, and the
  widget stays a grey placeholder). It draws every entry once for each size
  on the Home Screen, so an entry a minute fails. Text that counts down and
  the progress bar are system views that update themselves.

## Buttons

- **A small widget is one tap target.** Only its buttons and the widget as
  a whole do something.
- **A widget can't show an error.** A button whose request fails goes back
  to how it was on the next reload.
- The links the widgets open are listed in
  [mobile.md](./mobile.md#links).

## Building, testing and releasing

- **Run `bunx expo prebuild -p ios`** after changing
  `expo-target.config.js` or `app.json`.
- **Logs:** the extension's are in the device log under `KomposeWidgets`,
  WidgetKit's own under `chronod`.
- **On a simulator, a widget tapped by a script keeps its old picture,**
  with the tapped button dimmed, until the next touch. Apple's Reminders
  widget does the same. Check the result after swiping the page away and
  back.
- **A change to the widgets ships in a new binary.** The plugin tells the
  fingerprint only about each target's config file, so
  `fingerprint.config.js` lists `targets/`.
- **The extension is a second bundle ID with the app's App Group.** Both
  need the one-time credentials run in [ci-cd.md](./ci-cd.md#one-time-setup).
