# Task blocks

A task can be split into several scheduled blocks, one per work session, so
work done stays on the calendar when more time is added later. Rows live in
`task_block`; the operations are `tasks.split`, `tasks.addBlock`,
`tasks.updateBlock` and `tasks.deleteBlock`, also MCP tools.

## Invariants

- **A task with blocks is scheduled by them.** Its own `startDate`,
  `startTime` and `durationMinutes` copy its earliest unconfirmed block, or
  its latest block once every block is confirmed (`mirroredBlock`). Today,
  overdue, search, the widgets and MCP read the task row and need no block
  code. The server rewrites the copy after every block write
  (`mirroredSlot`). Nothing else may write those columns, so `tasks.update`
  refuses them, and a recurrence, on a task with blocks. The editors hide
  those fields and move blocks on the calendar instead.
- **A task with no rows is an ordinary task.** Nothing was backfilled. A task
  keeps its blocks down to one; deleting the last leaves it an ordinary task
  at the slot it had.
- **Worked time is only what the user confirms.** `worked_minutes` is null
  until the user says how long they worked; 0 means they didn't. Nothing sets
  it from elapsed time or a timer. A block that has ended unconfirmed "needs
  confirming", which the clients work out from the clock.
- **Repeating tasks can't have blocks.** A series edit rewrites each
  occurrence's row and would leave its blocks behind.
- **With [subtasks](./state.md#subtasks), a copied start isn't a date the
  user set**, and it moves on as blocks are confirmed. So a parent with blocks
  holds its subtasks to its due date only; its start would otherwise pass
  subtasks that were inside it. A subtask with blocks needs each unconfirmed
  one inside its parent's dates, as any of them can become its start, and
  `moveSubtasksInside` moves only those: a confirmed block is a record. The
  first split and the last delete switch a task between its start and its
  blocks, so every block write is checked against its parent and subtasks.
- **Block writes aren't in a transaction.** A second client can change the
  blocks between the subtask check and the write. Copy the schedule from
  the blocks read back after writing. If the copy fails, the next block
  write repairs it.

## Add time later

One `tasks.addBlock` call. A timed task with no blocks yet keeps its slot as
its first block, so the record of the work stays. `workedMinutes` confirms the
block the task showed, in the same call.
