# Task blocks

A task can be split into several scheduled blocks, one per work session, so
work done stays on the calendar when more time is added later. Rows live in
`task_block`; the operations are `tasks.split`, `tasks.addBlock`,
`tasks.updateBlock` and `tasks.deleteBlock`, also MCP tools.

## Invariants

- **A task with blocks is scheduled by them.** Its own `startDate`,
  `startTime` and `durationMinutes` copy its earliest open block, or
  its latest block once every block is done (`mirroredBlock`). Today,
  overdue, search, the widgets and MCP read the task row and need no block
  code. The server rewrites the copy after every block write
  (`copyScheduleFromBlocks`). Nothing else may write those columns, so `tasks.update`
  refuses them, and a recurrence, on a task with blocks.
- **A task with no rows is an ordinary task.** Nothing was backfilled. A task
  keeps its blocks down to one; deleting the last leaves it an ordinary task
  at the slot it had.
- **A done block counts its full duration as worked.** Only the user can
  say a block was worked. An open block (`done = false`) counts toward
  scheduled time only. The clients use the clock to tell when to ask.
  Completing the task leaves its blocks unchanged.
- **Repeating tasks can't have blocks.** A series edit rewrites each
  occurrence's row and would leave its blocks behind.
- **With [subtasks](./state.md#subtasks), a copied start isn't a date the
  user set**, and it moves on as blocks are done. So a parent with blocks
  holds its subtasks to its due date only; its start would otherwise pass
  subtasks that were inside it. A subtask with blocks needs each open
  one inside its parent's dates, as any of them can become its start, and
  `moveSubtasksInside` moves only those: a done block is a record. The
  first split and the last delete switch a task between its start and its
  blocks, so every block write is checked against its parent and subtasks.
- **Block writes aren't in a transaction.** A second client can change the
  blocks between the subtask check and the write. Copy the schedule from
  the blocks read back after writing. If the copy fails, the next block
  write repairs it.

## Add time later

`tasks.addBlock` leaves existing blocks unchanged. A timed task with no
blocks keeps its original slot as an open block alongside the new one.
The apps send both in one `tasks.split`: the first is the time shown in the
editor, saved or not.
