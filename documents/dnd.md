# Calendar drag and drop (web)

`CalendarDndProvider` (`apps/web/src/components/calendar/dnd-context.tsx`)
wraps the dashboard with `@dnd-kit/core`: tasks and Google events move and
resize in 15-minute steps (`MINUTES_STEP`). The helpers are
`components/calendar/dnd/`.

- **Slots and hour rows get their heights as inline pixel styles** (80px an
  hour, 20px a slot), not rem classes like `h-5`, so the grid, the blocks
  and the drop targets stay aligned when the browser's default font size
  isn't 16px.

## Drop targets

Each day column registers one droppable (`day-column-<date>`) covering its
96 slot buttons. **The slots are not droppables:** one per slot was about
672 for a week, which dnd-kit registers in quadratic time on every
navigation and re-renders on every hovered-slot change.

`calendarCollisionDetection` works the slot out from geometry
(`dnd/day-column-slots.ts`) and puts it on the column's collision as
`data.slot`; `getDropSlot(collisions)` reads it back.

- **The pointer picks the day.** A block can be narrower than its column or
  as wide as the task list, so its own middle can be a day away.
- **The nearest slot line to a moved block's top, or to a dragged edge, picks
  the time,** so a slip of a few pixels changes nothing, whichever way it
  goes. A task from the list and an item in the all-day row have no place in
  the hours yet: they land on the slot under the pointer.
- The all-day row takes any move. A task gets the day under the pointer and
  loses its time; an event shifts by the days the pointer crossed.
- A day of the month takes any move. An item shifts by the days between the
  one grabbed and the one under the pointer, and keeps its time. So does a row
  of the list, which gets the day under the pointer. The month never turns
  mid-drag, so only the weeks in sight are in reach.
- Only a task on the calendar can land on the task list, where it loses its
  time. A row dropped back on its own list, often a click that slipped, keeps
  it.

## Several selected tasks

- Dragging the row of a selected task takes the other selected ones along,
  except those that are done. A block on the calendar moves alone.
- **Among the hours they follow one another** in the list's order, each from
  the next quarter hour. All at the same time would leave each a sliver of
  the column. They don't go around what's planned there; one task doesn't
  either.
- A drop saves as Schedule in the list's heading does (`useUpdateTogether`):
  one notice, one Undo, only this day of a repeating task, and no question
  about subtasks.

## Moving and resizing

- **A task's row and block drag only for a press that starts on them**
  (`ownPresses` in `dnd/helpers.ts`). The task editor is rendered from
  them, and React bubbles a portal's events to its React parents, so a
  press inside the editor would otherwise start dragging the task.
  Control-click doesn't drag either: on a Mac it's a right-click with the
  primary button, and it opens the task's menu. dnd-kit already ignores
  the other buttons.
- **A finger drags by a hold of 400 ms,** as in the iPhone app (`carry.ts`).
  Sooner, a move is a scroll, and the browser cancels the pointer events once
  a scroll has begun. So a hold goes through dnd-kit's `TouchSensor`, which
  can still stop the scroll when it fires.
- **The menu opens when a held item is let go where it was,** as on iPad.
  Radix and Android both open it during the hold, under a finger that may be
  about to move, so `ownPresses` turns both off.
- **A finger gets resize handles only on the item it held last** (`heldAtom`),
  until the next press elsewhere or in its menu. No scroll can start from a
  handle, and one reaches 18 px past its block, so on any other block it would
  swallow scrolls, and taps on its neighbours. Focus can't stand in for the
  atom: a block that was only tapped has it too, once its editor closes.
- A move within a row or within the hours keeps the duration. As on iPad,
  dropping an event into the hours makes it an hour long. Dropping it into the
  row keeps every date it touches, with an exclusive end. A task keeps its
  length either way.
- A resize is at least 15 minutes and stays on the edge's own day
  (`resizedRange`): an end at midnight belongs to the day before, so an
  overnight item's end can be dragged on its second day. A target on
  another day is no resize.

## Preview

- `dragAtom` (`dnd/moving-item.ts`) holds the drag and its `landing`: what a
  drop right now would save. The preview draws it and the drop saves it, so
  the two can't differ. It's set in `onDragMove`, since `onDragOver` fires
  only when the hovered column changes.
- **dnd-kit can report one more move after the drag has ended:** it does so
  in an effect, which a cancel can overtake. A move with no drag in the atom
  is ignored.
- Over the hours the item is drawn in place of its block, as wide as the
  column, so its time fits even when the block shares the day. While it's
  dragged, a one-line block gives its time room before its title.
- In the month the bar itself follows the pointer and the day under it is
  lit. The bars of a week share its lines, so drawing the item in its new day
  would move the others at every step.
- An edge over another day changes nothing, so the block goes back to its
  own times.

## Scrolling at the grid's edges

- It starts with the drag's first move, not with the drag: dnd-kit never
  reports the end of a drag let go within a frame of its start, and the grid
  went on scrolling by itself.
- A drag held within 64px of the hours grid's top or bottom scrolls it, at
  the phone's speeds (`edgeScrollSpeed` in `@kompose/state/edge-scroll`),
  once the pointer has moved 12px toward that edge (`isHeadedTo`), so a
  block picked up near an edge and held still doesn't scroll. Vertical
  only: the days never turn mid-drag.
- **The slot needs no help from the scroll.** dnd-kit listens to the
  scrollers above the hovered column, so a scroll re-runs collisions and
  fires `onDragMove`. Its droppable rects follow their scroller (its `Rect`
  adjusts by the scroll since it measured), while the dragged rect (the
  block's or handle's from the drag's start plus the pointer's travel) stays
  under the pointer.

## Saving a drop

- A drop that leaves the start and end unchanged saves nothing and asks
  nothing: the payload builders return `null` for it.
- **A recurring event's occurrence asks for the scope first,** in the
  shared scope dialog (`eventSaveDisabledScopes`). Updates to the master
  keep its date and all-day setting. This includes This and following
  on the first occurrence. Later splits copy the rule verbatim, so drops
  can split only a single uncounted RRULE that includes the new start.
  With an UNTIL, a split must also keep the date and all-day setting.
  Recurring tasks ask this-or-following in the same dialog.
- The series loads from the moment an occurrence's drag starts, so the
  dialog usually opens with its choices ready. It stays open while the save
  runs, and a failure keeps it open with the app's error toast.
- For the series, a drop sends only its new time (`eventForScope`), so an
  occurrence renamed on its own keeps its title, guests and place.
- Task payloads carry `Temporal.PlainDate` and `Temporal.PlainTime`; Google
  payloads carry offset date-time strings plus `timeZone`
  ([temporal.md](./temporal.md#task-scheduling)).

## iPad: sidebar and calendar

In the workspace the sidebar is the phone's tray: rows and blocks go through
the calendar's carry layer and the tray's rules
(`components/calendar/task-tray.tsx`).

- A block dropped on the sidebar loses its day and time whatever list the
  sidebar shows, as on the web, so the same drop always means the same.
- A hold on a sidebar row carries it. iOS's long-press menu took the hold
  from the carry, so while the grid is in view the row's menu opens from
  code when the row is let go where it was.
- A hidden sidebar comes out while a task is carried over the hours' labels.
  Events don't bring it out, as the closed tray's button doesn't take them.
