# Calendar drag and drop (web)

`CalendarDndProvider` (`apps/web/src/components/calendar/dnd-context.tsx`)
wraps the dashboard with `@dnd-kit/core`: tasks and Google events move and
resize in 15-minute steps (`MINUTES_STEP`). The helpers are
`components/calendar/dnd/`.

- **The hours and their labels get their heights as inline pixel styles**
  (80px an hour), not rem classes like `h-20`, so the grid, the blocks and
  the drop targets stay aligned when the browser's default font size isn't
  16px.

## Drop targets

Each day column registers one droppable (`day-column-<date>`). **The
15-minute slots are not droppables:** one per slot was about 672 for a week,
which dnd-kit registers in quadratic time on every navigation and re-renders
on every hovered-slot change. Nor are they elements: the pointer's height in
the column gives the slot (`slotIndexAt`).

`calendarCollisionDetection` works the slot out from geometry
(`dnd/day-column-slots.ts`) and puts it on the column's collision as
`data.slot`; `getDropSlot(collisions)` reads it back.

- **The pointer picks the day.** A block can be narrower than its column or
  as wide as the task list, so its own middle can be a day away.
- **The nearest slot line to a moved block's top, or to a dragged edge, picks
  the time,** so a slip of a few pixels changes nothing, whichever way it
  goes. A task from the list and an all-day bar have no place in the hours
  yet: they land on the slot under the pointer.
- Only an event move can land on the all-day row. A task let go there or on the
  day names stays as it was: the hour behind them can't be seen.
- **An edge pulled over the header stays with the first hour in sight,** as
  that's how earlier hours scroll into view.
- Only a task's block can land on the task list, where it loses its time. A
  row dropped back on its own list, often a click that slipped, keeps it.

## Moving and resizing

- **A task's row and block drag only for a press that starts on them**
  (`ownPresses` in `dnd/helpers.ts`). The task editor is rendered from
  them, and React bubbles a portal's events to its React parents, so a
  press inside the editor would otherwise start dragging the task.
  Control-click doesn't drag either: on a Mac it's a right-click with the
  primary button, and it opens the task's menu. dnd-kit already ignores
  the other buttons.
- A move within a row or within the hours keeps the duration. As on iPad,
  dropping into the hours makes a one-hour event. Dropping into the row
  keeps every date the event touches, with an exclusive end.
- A resize stays on the edge's own day (`resizedRange`), and is at least
  15 minutes where that day has room: an end at midnight belongs to the day
  before, so an overnight item's end can be dragged on its second day. A
  target on another day is no resize.

## Preview

- `handleDragMove` (dnd-kit's `onDragMove`) reads the slot from the top
  collision and builds the preview (`computePreviewForDrag`). It skips
  moves whose slot and column rect are unchanged. `onDragOver` isn't used:
  it fires only when the hovered column changes.
- The hovered slot is written to `dropSlotAtom`, and each column draws one
  highlight that re-renders only when its own slot changes.
- The preview follows the same snapping and clamping as the drop.

## Scrolling at the grid's edges

- A drag held within 64px of the hours grid's top or bottom scrolls it, at
  the phone's speeds (`edgeScrollSpeed` in `@kompose/state/edge-scroll`),
  once the pointer has moved 12px toward that edge (`isHeadedTo`), so a
  block picked up near an edge and held still doesn't scroll. Vertical
  only: the days never turn mid-drag.
- **The slot needs no help from the scroll.** dnd-kit listens to the
  scrollers above the hovered column, so a scroll re-runs collisions and
  fires `onDragMove`. Its droppable rects follow their scroller (its `Rect`
  adjusts by the scroll since it measured), while the dragged rect (the
  overlay, or a resize handle's rect from the drag's start plus the
  pointer's travel) stays under the pointer.
- **A drop saves the slot the drawn preview shows,** not its own
  collisions. The preview is drawn on the next frame, and while the grid
  scrolls the drop's collisions can already be a slot further on: about
  four in ten releases mid-scroll saved 15 minutes past the preview.

## Saving a drop

- A drop that leaves the start and end unchanged saves nothing and asks
  nothing: the payload builders return `null` for it.
- **A recurring event's occurrence asks for the scope first,** in the
  shared scope dialog (`eventSaveDisabledScopes`). A drop never moves the
  master to another day, or to or from all-day. This includes This and following
  on the first occurrence. Later splits copy the rule and shorten only its
  COUNT. So drops can split only a single uncounted RRULE that includes the
  new start.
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
