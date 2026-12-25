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

The slot under a drag is worked out from geometry in
`dnd/day-column-slots.ts`, reproducing what a droppable per slot gave:

- `calendarCollisionDetection` runs dnd-kit's `rectIntersection`, falling
  back to `closestCenter`, with each column measured as the slot that would
  win inside it. So columns compete with the sidebar droppable as the slots
  did.
- The chosen slot is on the column's collision as `data.slot` (`DropSlot`);
  `getDropSlot(collisions)` reads the winner's, and `slotDateTime(slot)`
  gives its `ZonedDateTime`. Timed moves and resizes follow the dragged rect.
- Only an event move can land on the all-day row. Use the pointer for
  that row and for bars entering the hours. A bar can span several days,
  so its center may be days away from the date under the pointer.
- Picking the slot in closed form ignores dnd-kit's 4-decimal rounding of
  intersection ratios, so an edge within about 0.01px of a slot boundary
  can land on the later of two near-tied slots, where per-slot droppables
  picked the earlier.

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
- A resize is at least 15 minutes and stays on the edge's own day
  (`resizedRange`): an end at midnight belongs to the day before, so an
  overnight item's end can be dragged on its second day. A target on
  another day is no resize.
- An end handle snaps to the bottom of the hovered slot (one step added).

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
  shared scope dialog (`eventSaveDisabledScopes`). A weekly series on one
  day goes along to the new day (`movedSeries`); the rest of this is for
  every other one. Updates to the master
  keep its all-day setting, and Entire series its date. This and following
  on the first occurrence updates the master too, and starts it on the new
  day. Splits copy the rule verbatim, so drops
  can split only a single uncounted RRULE that includes the new start, with
  or without exception dates.
  With an UNTIL, a split must also keep the date and all-day setting.
  Recurring tasks ask this-or-following in the same dialog.
- The series loads from the moment an occurrence's drag starts, so the
  dialog usually opens with its choices ready. It stays open while the save
  runs, and a failure keeps it open with the app's error toast.
- A drop sends only the event's new time, so what changed elsewhere
  meanwhile stays, and an occurrence's own title doesn't reach its series.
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
