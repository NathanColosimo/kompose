# Widgets

`widgets.snapshot` (`packages/api/src/routers/widgets`) is the one read
the iOS Home Screen widgets will draw from. This note holds what its code
doesn't say.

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
