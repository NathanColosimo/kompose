# Task order

Tasks in the Inbox and in a day's Unplanned section are in the order they
were put in by hand. A task that has never been moved sorts by when it was
created, newest first, so a new task is at the top.

## Data

`task.sort_key` (text, nullable; `sortKey` in the API) is the task's place.
The smaller key sorts first. Null means "never moved": the task then sorts
as the key of its `createdAt`, which is computed when sorting and never
stored. So no task needed a key written when the column was added, and
adding a task writes none.

A key is a string of the digits `0-9A-Za-z`, read as the digits of a
base-62 fraction, and it never ends in `0`. Two keys compare as plain
strings by code unit, which is the order of the digits above. Never compare
them with a locale (`localeCompare`, a database collation other than `C`):
letters would sort across cases. Nothing sorts by key in SQL today; the
lists are sorted where they are drawn.

The first eight digits are a time: milliseconds counted back from the far
future, so a later time is a smaller key. Digits after the eighth are what
fitting a task between two others adds.

`packages/api/src/routers/task/order.ts` has all of it:

- `keyAt(ms)`: the key of a moment.
- `keyBetween({ above, below, now })`: the key for a task put between two
  rows, or at an end.
  - At the top it is the time now, so a task created later still lands
    above it, as every new task does. If this device's clock is behind the
    first row's key, it is a millisecond newer than that key instead.
  - At the bottom it is a millisecond older than the last row.
  - Between two rows it is about halfway. A key grows by one digit about
    every sixth time a task is put into the same gap, since each digit
    halves 62 ways. A thousand drops into one gap give a key under 400
    characters (tested), so nothing rebalances keys.
  - Two rows with the same key (see "Two devices") have nothing between
    them: the task takes that key too.
- `inOrder(tasks)`: the tasks in order, by key and then by ID. Every list
  ordered by hand reads this, on the phone and the web.
- `keyForMove(tasks, { from, to, now })`: the key that takes the task at
  `from` to place `to`.

A move writes one row: only the moved task's key changes.

## Which lists

- **Inbox** and **Unplanned** (Today, or any day on the web): in order by
  key (`use-task-sections.ts`). The calendar's list of Inbox tasks to put
  in a free slot uses the same order (`slot-tasks.ts`).
- **A tag's list**: by due date, then start date, as before. Tasks that
  share both are in order by key (`use-tag-task-sections.ts`). It can't be
  reordered by dragging, since its order is mostly dates.
- **Overdue, Planned, Upcoming, Done**: by their dates and times. The key
  plays no part.

A task has one key, not one for each list. The Inbox and the Unplanned
section never hold the same task, so they don't compete for it, and a
tag's list only breaks ties with it.

## What changes a task's place

- **A drag** (`tasks.update` with `sortKey`). On a repeating task it moves
  that occurrence and leaves it part of its series (`isException` stays as
  it was).
- **A new start date, or none.** The task joins another list, and goes to
  its top, as a new task would: the server sets the key to the time now
  (`withPlaceAfterMove` in `client.ts`) unless the update gives one.
  `use-tasks.ts` predicts the same key in its optimistic update, so the row
  doesn't move when the server answers. Setting the date a task already has
  changes nothing.
- **Nothing else.** Completing a task and undoing it, editing it, tagging
  it and setting a time leave the key alone, so a task that comes back to a
  list is where it was.
- **Occurrences of a repeating task** each have their own key and start
  with none. One isn't given the place of the one before it: it belongs to
  another day's list.
- `sortKey: null` puts a task back where its creation time sorts. No
  screen sends it.

The MCP `update_task` tool takes `sortKey` too, as it shares the contract.

## Two devices

The last write wins, for each task. Two devices that move different tasks
both keep their moves. They can also compute the same key for two tasks
dropped into the same gap. Those two then sort by ID, the same way
everywhere, until one is moved again, which gives it a key of its own.

## Dragging

- **Phone:** hold a row in the Inbox or Unplanned for a quarter of a
  second, then move. See "Reordering by dragging" in
  [mobile.md](./mobile.md#tasks-implementation).
- **Web:** shows the same order and can't change it. The sidebar's drag is
  for dropping a task on the calendar (`@dnd-kit/core`, with its own
  collision rules for the grid; see [dnd.md](./dnd.md)), and reordering in
  the list would need a second kind of drop target in the same drag.
