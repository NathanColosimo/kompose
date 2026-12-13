# Task blocks

A task can be split into several scheduled blocks, one per work session, so
work done stays on the calendar when more time is added later. Rows live in
`task_block`; the operations are `tasks.split`, `tasks.addBlock`,
`tasks.updateBlock` and `tasks.deleteBlock`, also MCP tools.

## Invariants

- **Only split tasks have rows.** A task with no rows is an ordinary task, and
  nothing was backfilled. After every change the server folds a task left with
  one unconfirmed block back into an ordinary task at that block's time and
  drops the row. A lone confirmed block stays, so the work stays visible.
  Deleting the last block leaves the task unscheduled (no start date or time).
- **The task row mirrors its next open block.** For a split task, the task's
  `startDate`, `startTime` and `durationMinutes` are those of its earliest
  unconfirmed block, or its latest block once every block is confirmed. Today,
  overdue, search, widgets, MCP and clients that don't know about blocks read
  the task row and keep working. Only a search by start date also matches the
  task's other blocks, so an agent asking about a day finds the task there.
  Every block write rewrites the mirror in the same transaction, with the task
  row locked.
- **Worked time is only what the user confirms.** `worked_minutes` is null
  until the user says how long they worked; 0 means they didn't. Nothing sets
  it from elapsed time or a timer. A block that has ended unconfirmed "needs
  confirming".
- **Repeating tasks can't be split.** A series edit would have to carry each
  occurrence's blocks along, so splitting, adding a block to, or setting a
  recurrence on a split task is refused.

## Plain task updates on a split task

`tasks.update` keeps working for clients that only know the task row:

- A changed start date, start time or length moves the open block (the one the
  task mirrors). If that move makes another open block the earliest, the task
  then mirrors that one.
- Unchanged values are ignored, since editors send the whole form.
- Clearing the start date or time is refused: delete blocks to unschedule.
- Moving a task whose blocks are all confirmed is refused: add a block.

## Clients

- "Add time later" is one `tasks.addBlock` call with `confirmBlock` (the
  block the user worked in, by ID, or `null` for the slot of a task not split
  yet, and the minutes worked) and the new block. A task not split yet keeps
  its timed slot as its first block. Only an unconfirmed block can be
  confirmed this way, so a retried request changes nothing.
- Completing a task changes nothing on the server. When the task has a block
  that needs confirming, the client asks whether to count it as worked. It
  marks the task done first and then sets the block with `tasks.updateBlock`:
  confirming moves the task's slot on to its next block, and an editor's save
  that changed the slot would move it back.
- Undoing a completion only reopens the task. A block the user counted as
  worked stays counted.
