# Temporal API Usage

Kompose uses `temporal-polyfill` for date/time handling. Prefer Temporal's
constructors and methods directly; reserve helpers for domain logic, formatting,
and native `Date` boundaries.

## Core types

| Type | Use |
| --- | --- |
| `PlainDate` | Calendar dates: task start dates and due dates |
| `PlainTime` | Time of day: task start times |
| `ZonedDateTime` | A date and time in a timezone: calendar positions and event bounds |
| `Instant` | UTC timestamps: task creation, update and completion times, and API instants |

`currentDateAtom` stores a `PlainDate`; `timezoneAtom` stores a timezone ID.
Both live in `packages/state/src/atoms/current-date.ts`.

## Task scheduling

Task dates and times are separate database fields in
`packages/db/src/schema/task.ts`:

```ts
dueDate: plainDate("due_date"),
startDate: plainDate("start_date"),
startTime: plainTime("start_time"),
```

A task is scheduled on the calendar only when both `startDate` and `startTime`
are present. Combine them with the user's timezone when an instant or calendar
position is needed:

```ts
const start = task.startDate.toZonedDateTime({
  plainTime: task.startTime,
  timeZone,
});
const end = start.add({ minutes: task.durationMinutes });
```

## Text only at the edges

Code holds Temporal values from the database to the screen. A date is text
only in Postgres, on the wire, and where a provider hands it over. In between,
compare and count with Temporal (`PlainDate.compare`, `.add`, `.until`).

- **Database:** `packages/db/src/schema/temporal.ts` has a column type for
  each kind (`plainDate`, `plainTime`, `instant`, `instantTz`). A query returns
  Temporal values, and takes them in `values`, `set` and filters such as `eq`,
  `between` and a relational `where`. A raw `sql` fragment doesn't know the
  column, so a Temporal value in one throws: write its text there. A custom
  column has no `.defaultNow()`; ``.default(sql`now()`)`` makes the same SQL.
  Better Auth's tables keep JS `Date`s.
- **oRPC:** `rpcSerializer` (`packages/api/src/rpc-serializer.ts`) marks each
  Temporal value in a request or response, and the other side turns it back.
  The route's handler and both apps' links are all given one. The phone's
  returns the same object for text it has read before, so a refetch costs less.
- **Text still has to be read.** The schemas in `temporal.ts`
  (`plainDateSchema`, `plainTimeSchema`, `instantSchema`) take a Temporal value
  or its ISO text. An agent sends text over MCP, and so does an app build older
  than the server: an open tab, or a phone that hasn't taken the update. That
  build gets ISO text back too, which its own codecs read. A new build never
  meets an old server (the release order in [ci-cd.md](./ci-cd.md#releases-releaseyml)).
- **Query cache:** TanStack keeps the object a refetch didn't change, but takes
  every Temporal value as changed. Both apps set `keepUnchanged`
  (`packages/state/src/keep-unchanged.ts`) in its place, so a row with a date
  in it is kept too.
- **Widgets:** the snapshot the Swift widget reads stays plain JSON text.
- **Providers:** WHOOP's schema turns its timestamps into `Instant`s, and its
  client writes the request window back out. Cronometer's `readDay` takes a
  `PlainDate` and writes the day in Cronometer's own form.

A `Map` keyed by day uses the date's string, because equal `PlainDate`s can be
different objects.

## Helpers

Shared helpers are `packages/state/src/temporal-utils.ts`. The web's calendar
math, display and native `Date` conversions are
`apps/web/src/lib/temporal-utils.ts`.

## UI boundaries

Web date pickers expect native `Date` objects. Convert at the boundary while
keeping form state as Temporal values:

```tsx
<Calendar
  selected={field.value ? temporalToPickerDate(field.value) : undefined}
  onSelect={(date) => field.onChange(date ? pickerDateToTemporal(date) : null)}
/>
```

These picker helpers preserve the local calendar date without timezone
conversion. `zonedDateTimeToDate` instead preserves an instant.

Never use `date.toISOString().split("T")[0]` for a local date: converting to UTC
can shift the day. Use `dateToDateString` or `pickerDateToTemporal`.

## Timestamp parsing and timezone rules

`isoStringToZonedDateTime(str, timeZone)` handles three timestamp forms:

- A trailing `Z`: parse as an instant, then convert to `timeZone`.
- An explicit offset: parse as an instant, then convert to `timeZone`.
- No offset, including Postgres strings with a space separator: parse as a
  local date-time in `timeZone`.

Task `startTime` is a time-only field; combine it with `startDate` as shown
above instead of passing it to this timestamp parser.

An `instant` column reads its database timestamp, which has no offset, as UTC.
That differs from the web timestamp helper's local-time interpretation.

For Google Calendar, send a timestamp with an offset or `Z`; timed event
payloads also carry `timeZone` to preserve recurrence behavior. Calendar drag
payloads use offset strings with `timeZoneName: "never"` and
`calendarName: "never"`, rather than bracketed Temporal timezone annotations.

## Comparing

- Use `.equals()` for Temporal value equality; `===` compares object
  references.
- Time-zone-aware arithmetic accounts for DST, so adding calendar days is
  not adding a fixed number of hours.
- A day ends at the start of the next date, not one day after its own start.
  Where the clocks skip midnight (Egypt, Chile, Cuba, Lebanon, the Azores), a
  day starts at 01:00, and adding a day to that gives 01:00.
