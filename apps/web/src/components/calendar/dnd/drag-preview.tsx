import { DndContext, useDndContext } from "@dnd-kit/core";
import { eventTitle } from "@kompose/google-cal/event-title";
import {
  daySegment,
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import type { Temporal } from "temporal-polyfill";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR, SLOT_HEIGHT } from "../constants";
import { GoogleCalendarEvent } from "../events/google-event";
import { TaskEvent } from "../events/task-event";
import { draggedRange } from "./drop-handlers";
import { draggedItem, pressPlace } from "./helpers";

/** The dragged item's block on this day, as it is if it's let go now. */
export function DragPreview({
  day,
  timeZone,
}: {
  day: Temporal.PlainDate;
  timeZone: string;
}) {
  const drag = useDndContext();
  const range = draggedRange(drag);
  const segment = range && daySegment(range.start, range.end, day, timeZone);
  const data = draggedItem(drag.active);
  if (!(segment && data)) {
    return null;
  }
  const top = minutesFromMidnight(segment.segmentStart);
  const height = ((segmentEndMinutes(segment) - top) * PIXELS_PER_HOUR) / 60;
  const block = {
    ...range,
    ...segment,
    uncoveredMinutes: Number.POSITIVE_INFINITY,
  };
  return (
    <div
      className="absolute inset-x-px rounded-md shadow-lg"
      data-dragged
      inert
      style={{
        height: Math.max(height, SLOT_HEIGHT),
        top: (top * PIXELS_PER_HOUR) / 60,
      }}
    >
      {/* Its own context: the grid's has the block where it was, by the same ID. */}
      <DndContext>
        {data.type === "task" ? (
          <TaskEvent {...block} block={data.block} task={data.task} />
        ) : (
          <GoogleCalendarEvent {...block} source={data.source} />
        )}
      </DndContext>
    </div>
  );
}

/** Beside the pointer, inside the window. */
const chipPlace = ({
  clientX,
  clientY,
}: Pick<PointerEvent, "clientX" | "clientY">) =>
  `min(${clientX + 8}px, 100vw - 100% - 8px) min(${clientY + 8}px, 100vh - 100% - 8px)`;

function followPointer(chip: HTMLElement | null) {
  const follow = (event: PointerEvent) =>
    chip?.style.setProperty("translate", chipPlace(event));
  window.addEventListener("pointermove", follow);
  return () => window.removeEventListener("pointermove", follow);
}

/**
 * The closed hand while an item moves, whatever it crosses. Off the hours the
 * item's name goes with it.
 */
export function DragHand() {
  const drag = useDndContext();
  const data = draggedItem(drag.active);
  if (!data || data.direction) {
    return null;
  }
  return (
    <div
      className="fixed inset-0 z-50 cursor-grabbing"
      // It lies over the hours, which would no longer scroll.
      onWheel={({ deltaY }) =>
        document
          .querySelector("[data-hours-scroller]")
          ?.scrollBy({ top: deltaY })
      }
    >
      <div
        className={cn(
          "bg-popover text-popover-foreground absolute top-0 left-0 max-w-60 truncate rounded px-2 py-1 text-xs shadow-lg",
          draggedRange(drag) && "invisible"
        )}
        ref={followPointer}
        style={{ translate: chipPlace(pressPlace(drag.activatorEvent)) }}
      >
        {data.type === "task" ? data.task.title : eventTitle(data.source.event)}
      </div>
    </div>
  );
}
