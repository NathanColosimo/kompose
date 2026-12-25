import type { ClientRect, Collision, CollisionDetection } from "@dnd-kit/core";
import { pointerWithin } from "@dnd-kit/core";
import { Temporal } from "temporal-polyfill";
import { SLOT_HEIGHT } from "../constants";
import { MINUTES_STEP } from "./helpers";
import type { DayColumnDropData, DragData } from "./types";

const SLOTS_PER_DAY = (24 * 60) / MINUTES_STEP;
/** The hour labels beside the first day (w-16) count as that day. */
const HOUR_LABELS_WIDTH = 64;

/** The 15-minute slot a drag targets within a day column droppable. */
export interface DropSlot {
  column: DayColumnDropData;
  /** 0 = midnight. */
  index: number;
}

/** Where a drag points, for the slot it lands on. */
function aim(
  data: DragData,
  dragged: ClientRect,
  pointer: { x: number; y: number }
) {
  if ("direction" in data) {
    // The edge goes to its nearest slot line. A third of its grip is past it.
    return {
      x: dragged.left + dragged.width / 2,
      y:
        data.direction === "start"
          ? dragged.top + dragged.height / 3 + SLOT_HEIGHT / 2
          : dragged.bottom - dragged.height / 3 - SLOT_HEIGHT / 2,
    };
  }
  if (data.grabOffsetMinutes === undefined) {
    return pointer;
  }
  // A block stays where it was taken: its top goes to the nearest slot line.
  return { x: pointer.x, y: dragged.top + SLOT_HEIGHT / 2 };
}

/**
 * What's under the pointer: the all-day row, or the task list for a task on
 * the calendar (a row is in it already). Else the nearest day column and the
 * slot aimed at (`DropSlot`); none further off than the hour labels, nor in
 * the agenda and the month.
 */
export const calendarCollisionDetection: CollisionDetection = (args) => {
  const data = args.active.data.current as DragData | undefined;
  const pointer = args.pointerCoordinates;
  if (!(data && pointer)) {
    return [];
  }
  const ofType = (type: string | undefined) =>
    args.droppableContainers.filter(
      ({ data: { current }, node }) =>
        // Not on the days a phone keeps to either side of those in view.
        current?.type === type && !node.current?.closest("[inert]")
    );
  if (!("direction" in data)) {
    const allDay = ofType("all-day");
    const list = data.type === "task" && !data.isRow ? ofType(undefined) : [];
    const over = pointerWithin({
      ...args,
      droppableContainers: [...allDay, ...list],
    });
    // Above the hours, a miss must not snap to a slot behind the header.
    const header = allDay[0] && args.droppableRects.get(allDay[0].id);
    if (over.length > 0 || (header && pointer.y < header.bottom)) {
      return over;
    }
  }

  const { x, y } = aim(data, args.collisionRect, pointer);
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
    const index = Math.floor((y - rect.top) / SLOT_HEIGHT);
    const slot: DropSlot = {
      column: column.data.current as DayColumnDropData,
      index: Math.min(Math.max(index, 0), SLOTS_PER_DAY - 1),
    };
    distance = away;
    nearest = [{ data: { slot }, id: column.id }];
  }
  return nearest;
};

/** The day-column slot of the winning collision, if it is a day column. */
export function getDropSlot(
  collisions: Collision[] | null
): DropSlot | undefined {
  return collisions?.[0]?.data?.slot;
}

export function slotDateTime({
  column,
  index,
}: DropSlot): Temporal.ZonedDateTime {
  return column.date.toZonedDateTime({
    plainTime: new Temporal.PlainTime().add({ minutes: index * MINUTES_STEP }),
    timeZone: column.timeZone,
  });
}
