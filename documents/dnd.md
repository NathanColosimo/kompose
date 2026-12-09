# Calendar DnD Notes

## Overview

- DnD is powered by `@dnd-kit/core` via `CalendarDndProvider` wrapping dashboard layout.
- Supports moving and resizing for tasks and Google events with 15-minute slot granularity.
- Positioning uses `PIXELS_PER_HOUR` (80px) and 15-minute slots (20px) for layout math. Slots and hour-gutter rows get those heights as inline pixel styles, not rem classes like `h-5`, so the grid, event positions and drop targets stay aligned when the browser's default font size isn't 16px.
- Uses Temporal API (`ZonedDateTime`, `PlainDate`) for all date/time handling.

## Current structure

- DnD helpers/types: `dnd/helpers.ts`, `dnd/types.ts`, and `dnd/drop-handlers.ts` (snap/clamp math, drag shapes, payload builders).
- Drop targets: `dnd/day-column-slots.ts` (collision detection, the hovered-slot atom, slot to `ZonedDateTime`).
- Provider: `dnd-context.tsx` wires sensors, preview, and mutations using shared helpers.
- Events: `events/task-event.tsx` and `events/google-event.tsx` handle render + drag/resize handles.
- Time grid: `time-grid/time-slot.tsx` (click-to-create mouse handlers, grid lines), `time-grid/day-column.tsx` (column + its droppable and slot highlight), `time-grid/day-header.tsx`, `time-grid/time-gutter.tsx`, `time-grid/slot-utils.ts` (hours/minutes constants). Paths in this section are relative to `apps/web/src/components/calendar/`.

## Drop targets

Each day column registers one droppable (`day-column-<date>`), covering exactly its 96 slot buttons. The slots themselves are not droppables: registering one per slot cost ~672 droppables for a week, which dnd-kit registers in quadratic time on every navigation and re-renders on every hovered-slot change.

The slot under a drag is derived from geometry in `dnd/day-column-slots.ts`, reproducing what one droppable per slot gave:

- `calendarCollisionDetection` runs dnd-kit's own `rectIntersection`, falling back to `closestCenter`, with each column measured as the slot that would win inside it. For intersection that is the earliest slot with the most vertical overlap (the first slot the dragged rect fully covers, else the one holding its center); for the fallback, the slot holding the dragged rect's center. Columns therefore compete with the sidebar droppable as the slots did.
- The chosen slot is recorded on each column's collision as `data.slot` (`DropSlot`: `{ column, columnRect, index }`); `getDropSlot(collisions)` reads the winner's. The target follows the dragged rect (overlay or resize handle), not the pointer.
- Picking the slot in closed form ignores dnd-kit's 4-decimal rounding of intersection ratios, so a dragged edge or center within ~0.01px of a slot boundary can land on the later of the two near-tied slots, where per-slot droppables picked the earlier one.

### DayColumnDropData

```typescript
type DayColumnDropData = {
  type: "day-column";
  date: Temporal.PlainDate;
  timeZone: string;
};
```

`slotDateTime(slot)` builds the slot's wall-clock `ZonedDateTime` from `date`, the index and `timeZone`.

### DragData

- `task` / `task-resize` (`direction: start|end`).
- `google-event` / `google-event-resize` (`direction: start|end`), carrying `{ accountId, calendarId, event, start, end }`.

Google events carry `start`/`end` as `ZonedDateTime` for duration calculations during drag.

## Move behavior

- Body drag uses `task`/`google-event` types; the target time is `slotDateTime(getDropSlot(collisions))`.
- Duration is preserved on move (end = start + duration).
- A task's row and block drag only for a press that starts on them (`ownPresses` in `dnd/helpers.ts`). The task editor is rendered from them, and React bubbles a portal's events to its React parents, so a press inside the editor would otherwise start dragging the task.

## Resize behavior

- Top/bottom handles (`cursor-n-resize` / `cursor-s-resize`) use resize data types.
- Minimum duration: 15 minutes (`MINUTES_STEP`). Resizes clamp to original day (no cross-day expansion).
- End-handle resizes snap to the bottom of the hovered slot by adding one 15-minute step.
- Start-handle resizes clamp to min duration and day start; end-handle resizes clamp to min duration and day end.
- `resizedRange` in `dnd/helpers.ts` does the clamping: the dragged edge stays on its own day (`edgeDay`; an end at midnight belongs to the day before, so an overnight item's end can be dragged on its second day), and a target on another day is no resize.

## Preview logic

- `handleDragMove` (dnd-kit `onDragMove`) reads the slot from the top collision and builds previews via `computePreviewForDrag`, positioned from the column rect. It skips moves whose slot and column rect are unchanged. `onDragOver` is not used, since it fires only when the hovered column changes.
- Hovered-slot highlight: `handleDragMove` writes the `DropSlot` to `dropSlotAtom`; each column renders one absolutely positioned highlight that re-renders only when its own slot changes.
- Height = duration/60 \* `PIXELS_PER_HOUR`, min 20px.
- Preview follows the same snapping/clamping rules (including end-handle +15min adjust), and is as wide as the blocks, leaving the column's free strip (`COLUMN_FREE_STRIP`).
- Drag overlay (title pill) is shown only for move drags; hidden during resize drags.

## Colors

- Google event colors render using a normalized pastel palette (per-account `normalizedGoogleColorsAtomFamily`).

## Mutations

- Tasks: `orpc.tasks.update` with optimistic updates and refetch on settle.
- Google events: `orpc.googleCal.events.update` with invalidate on settle.
- A drop that leaves the item's start and end unchanged (dropped back where it started) saves nothing and asks nothing: the payload builders return `null` for it.
- A recurring event's occurrence (moved or resized) asks for the scope first, in the shared event scope dialog (`eventSaveDisabledScopes`), as the editor does: a new day applies to this occurrence or from it on, since Entire series keeps the series' date; a time-only change can also apply to the entire series. The dialog names the event and its new time ("Retro → Mon, Nov 9 · 4:00 – 4:45 PM"). Recurring tasks ask this-or-following in the same dialog, naming the task and its new time.
- The series loads from the moment an occurrence's drag starts, so the dialog usually opens with its choices ready. It stays open while the save runs ("Saving…"), and a failure keeps it open and shows the app's normal error toast.
- For the series (This and following, Entire series), a drop sends only its new time (`eventForScope`, as the editor's save does), so an occurrence renamed on its own keeps its title, guests and place to itself.
- Payloads built via `buildTaskMoveUpdate`, `buildTaskResizeUpdate`, `buildGoogleMoveUpdate`, `buildGoogleResizeUpdate`.
- Task payloads carry `Temporal.PlainDate` and `Temporal.PlainTime`; Google event payloads carry offset date-time strings plus `timeZone`. See [temporal.md](./temporal.md#task-scheduling) for task storage and codecs.

## Constraints & defaults

- Granularity: 15 minutes (`MINUTES_STEP`), slot list in `SLOT_MINUTES`.
- Timezone: passed through component tree, stored in `ZonedDateTime`.
- Default scroll: 7 AM on mount (`DEFAULT_SCROLL_HOUR`).

## iPad (native app)

The workspace layout's drags are in `apps/native/components/workspace/task-drag.tsx`
(sidebar to calendar) and `apps/native/components/calendar/drag-session.ts` (a
block on the calendar).

- **Sidebar to calendar.** Hold a task row 250 ms (`PICK_UP_MS`) and carry it:
  a card with its title follows the finger, and over the calendar a block of the
  task's duration shows where it lands, on 15-minute slots, drawn in the lane
  it will land in (the day's width where nothing is beside it) as an outline
  with a faint tint and an opaque label with its title and time, just above
  it as a carried block's time tag is (under it at the top of the day, and
  where above it would cover a block's title and under it wouldn't,
  `dropLabelAbove`): on the slot, it covered the title of the block the task
  would land beside, just as it was being decided. In a lane
  narrower than 120 pt the label is that wide, over the blocks beside it and
  kept within the day: cut to the lane it read "Ba…" and "2:4…". The label
  is laid out in a box of its own, not inside the lane's outline, so its
  width never follows the lane's as the slot passes blocks: it read
  "2:45…" for a frame over one. The blocks it
  passes stay put, and their text isn't printed over. Drawn as wide as the
  day, it jumped into its lane as it was let go. The row it was taken from is
  dimmed to 35% while it is carried, as a block carried on the calendar is.
  Letting go schedules it (an optimistic save), where the blocks beside it
  make room.
  While the sidebar is drawn over the calendar, picking a task up hides it.
- **Calendar to sidebar.** A task's block dragged over the sidebar (while it is
  beside the calendar) becomes the same card under the finger, the block's chip
  on the grid is hidden, the block waits at its own time rather than at the
  time beside the finger, and the sidebar shows a drop area ("Take off the
  calendar", or "Today, without a time" while the Today list is open), its
  label in the middle and the rows under it veiled, so the label isn't read
  as over one of them.
  Letting go clears the task's time; events can't be dropped there. Over the
  sidebar the block neither scrolls the grid nor turns the page.
- **Calendar to a hidden sidebar.** Where the sidebar is hidden until asked for
  (a narrow window), holding a task's block shows a 56 pt strip at
  the calendar's left edge (`SidebarEdgeDrop`). Carrying the block onto it
  brings the sidebar out over the calendar, with its drop area; carrying it
  off hides the sidebar again. Let go on it, the sidebar stays 700 ms
  (`REVEAL_LINGER_MS`), so the task's new row is seen before it slides away.
- **Between days.** A block dragged beside the sidebar lands on the day under
  the finger, measured from the calendar's own left edge.

