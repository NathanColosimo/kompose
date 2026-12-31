import type { ClientRect, Collision, CollisionDetection } from "@dnd-kit/core";
import { pointerWithin } from "@dnd-kit/core";
import { Temporal } from "temporal-polyfill";
import { SLOT_HEIGHT } from "../constants";
import { MINUTES_STEP } from "./helpers";
import type { DayColumnDropData, DayDropData, DragData } from "./types";

const SLOTS_PER_DAY = (24 * 60) / MINUTES_STEP;
/** The hour labels beside the first day (w-16) count as that day. */
const HOUR_LABELS_WIDTH = 64;

/** The 15-minute slot a drag targets within a day column droppable. */
export interface DropSlot {
  column: DayColumnDropData;
  /** 0 = midnight. */
  index: number;
}

/** Above or below the column, its first or last slot. */
export const slotIndexAt = (y: number, column: { top: number }) =>
  Math.min(
    Math.max(Math.floor((y - column.top) / SLOT_HEIGHT), 0),
    SLOTS_PER_DAY - 1
  );

/** Where a drag points, for the slot it lands on. */
function aim(
  data: DragData,
  dragged: ClientRect,
  pointer: { x: number; y: number },
  hoursTop: number
) {
  if (data.direction) {
    // The edge goes to its nearest slot line. A third of its grip is past it.
    // Pulled over the header for earlier hours, it stays with those in sight.
    return {
      x: dragged.left + dragged.width / 2,
      y:
        data.direction === "start"
          ? Math.max(dragged.top + dragged.height / 3, hoursTop) +
            SLOT_HEIGHT / 2
          : Math.max(dragged.bottom - dragged.height / 3, hoursTop) -
            SLOT_HEIGHT / 2,
    };
  }
  if (data.grabOffsetMinutes === undefined) {
    return pointer;
  }
  // A block stays where it was taken: its top goes to the nearest slot line.
  return { x: pointer.x, y: dragged.top + SLOT_HEIGHT / 2 };
}

/**
 * What's under the pointer: the task list for a task's block (a row is in it
 * already), the all-day row for an event. Else the nearest day column and the
 * slot aimed at (`DropSlot`); none further off than the hour labels, nor in
 * the agenda and the month.
 */
export const calendarCollisionDetection: CollisionDetection = (args) => {
  const data = args.active.data.current as DragData | undefined;
  const pointer = args.pointerCoordinates;
  if (!(data && pointer)) {
    return [];
  }
  const ofType = (
    type: "all-day" | DayColumnDropData["type"] | DayDropData["type"]
  ) => args.droppableContainers.filter((c) => c.data.current?.type === type);
  const allDay = ofType("all-day");
  const isTask = data.type === "task";
  const over = pointerWithin({
    ...args,
    // An edge, and one of a task's blocks, always has a time.
    droppableContainers:
      data.direction || (isTask && (data.block || !data.start))
        ? []
        : ofType(isTask ? "task-list" : "all-day"),
  });
  // Above the hours, a miss must not snap to a slot behind the header.
  const header = allDay[0] && args.droppableRects.get(allDay[0].id);
  if (
    over.length > 0 ||
    (header && pointer.y < header.bottom && !data.direction)
  ) {
    return over;
  }

  const { x, y } = aim(data, args.collisionRect, pointer, header?.bottom ?? 0);
  let nearest: Collision[] = [];
  let distance = HOUR_LABELS_WIDTH;
  for (const column of ofType("day-column")) {
    const rect = args.droppableRects.get(column.id);
    if (!rect) {
      continue;
    }
    const away = Math.max(rect.left - x, x - rect.right);
    if (away > distance) {
      continue;
    }
    const slot: DropSlot = {
      column: column.data.current as DayColumnDropData,
      index: slotIndexAt(y, rect),
    };
    distance = away;
    nearest = [{ data: { slot }, id: column.id }];
  }
  return nearest;
};

export function slotDateTime({
  column,
  index,
}: {
  column: { date: Temporal.PlainDate; timeZone: string };
  index: number;
}): Temporal.ZonedDateTime {
  return column.date.toZonedDateTime({
    plainTime: new Temporal.PlainTime().add({ minutes: index * MINUTES_STEP }),
    timeZone: column.timeZone,
  });
}
