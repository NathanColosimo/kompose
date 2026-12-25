import type { ItemsByDay } from "@kompose/state/day-items";
import {
  dayItemsInOrder,
  daySegment,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { formatAllDayWhen } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { Temporal } from "temporal-polyfill";
import { minutesFromMidnight } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR, SLOT_HEIGHT } from "../constants";
import { GoogleCalendarEventPreview } from "../events/google-event";
import { TaskEventPreview } from "../events/task-event";
import { allDayDates } from "./drop-handlers";
import { MINUTES_STEP } from "./helpers";
import { dragAtom } from "./moving-item";

/** A day's part of the dragged item, drawn as it would be if let go now. */
export function DragPreview({
  day,
  items,
  timeZone,
}: {
  day: Temporal.PlainDate;
  items: ItemsByDay;
  timeZone: string;
}) {
  const drag = useAtomValue(dragAtom);
  if (drag?.landing?.type !== "hours") {
    return null;
  }
  const { data, landing } = drag;
  const segment = daySegment(landing.start, landing.end, day, timeZone);
  if (!segment) {
    return null;
  }
  const top = minutesFromMidnight(segment.segmentStart);
  const height = ((segmentEndMinutes(segment) - top) * PIXELS_PER_HOUR) / 60;
  const times = { ...segment, end: landing.end, start: landing.start };
  return (
    <div
      aria-hidden
      className={cn(
        // `before:` keeps the cursor where the pointer can be off the item: in
        // the day's free strip, and half a slot up or down.
        "pointer-events-auto absolute inset-x-px rounded-md shadow-lg before:absolute before:-inset-x-4 before:-inset-y-3",
        "direction" in data ? "cursor-ns-resize" : "cursor-grabbing"
      )}
      data-dragged=""
      style={{
        height: Math.max(height, SLOT_HEIGHT),
        top: (top * PIXELS_PER_HOUR) / 60,
        // What starts later lies over it, as it will once this is let go. Not
        // what would stand beside it, or its own title would be gone.
        zIndex: dayItemsInOrder(day.toString(), items).filter(
          ({ item }) =>
            "segmentStart" in item &&
            minutesFromMidnight(item.segmentStart) < top + MINUTES_STEP
        ).length,
      }}
    >
      {"task" in data ? (
        <TaskEventPreview {...times} task={data.task} />
      ) : (
        <GoogleCalendarEventPreview
          {...times}
          accountId={data.accountId}
          calendarId={data.calendarId}
          event={data.event}
        />
      )}
    </div>
  );
}

/**
 * Keeps a chip beside the pointer, inside the window, without a render for
 * every move.
 */
function followPointer(chip: HTMLElement | null) {
  const follow = (event: PointerEvent) => {
    if (chip) {
      chip.style.translate = `min(${event.clientX + 8}px, 100vw - 100% - 8px) min(${event.clientY + 8}px, 100vh - 100% - 8px)`;
    }
  };
  window.addEventListener("pointermove", follow);
  return () => window.removeEventListener("pointermove", follow);
}

/**
 * The moved item's name beside the pointer while it's off the hours, with
 * its days over the all-day row.
 */
export function DragChip() {
  const drag = useAtomValue(dragAtom);
  if (!drag || "direction" in drag.data) {
    return null;
  }
  const { data, landing } = drag;
  const title = data.type === "task" ? data.task.title : data.event.summary;
  const dates =
    data.type === "google-event" && landing?.type === "all-day"
      ? allDayDates(data, landing.days)
      : null;
  return (
    <div
      className={cn(
        // Over everything, so the hand stays closed whatever it crosses.
        "fixed inset-0 z-50 cursor-grabbing",
        landing === undefined || landing?.type === "hours" ? "invisible" : ""
      )}
    >
      <div
        className="bg-popover text-popover-foreground absolute top-0 left-0 max-w-60 -translate-full rounded px-2 py-1 text-xs shadow-lg"
        ref={followPointer}
      >
        <div className="truncate">{title || "(No title)"}</div>
        {dates ? (
          <div className="text-muted-foreground whitespace-nowrap">
            {formatAllDayWhen(dates.first, dates.last)}
          </div>
        ) : null}
      </div>
    </div>
  );
}
