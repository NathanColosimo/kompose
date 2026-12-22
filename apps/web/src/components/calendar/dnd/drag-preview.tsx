import { daySegment, segmentEndMinutes } from "@kompose/state/day-items";
import { formatAllDayWhen } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { Temporal } from "temporal-polyfill";
import { minutesFromMidnight } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR, SLOT_HEIGHT } from "../constants";
import { GoogleCalendarEventPreview } from "../events/google-event";
import { TaskEventPreview } from "../events/task-event";
import { allDayDates } from "./drop-handlers";
import { dragAtom } from "./moving-item";

/** A day's part of the dragged item, drawn as it would be if let go now. */
export function DragPreview({
  day,
  timeZone,
}: {
  day: Temporal.PlainDate;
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
        "pointer-events-auto absolute inset-x-px rounded-md shadow-lg",
        "direction" in data ? "cursor-ns-resize" : "cursor-grabbing"
      )}
      data-dragged=""
      style={{
        height: Math.max(height, SLOT_HEIGHT),
        top: (top * PIXELS_PER_HOUR) / 60,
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

/** Keeps a chip beside the pointer without a render for every move. */
function followPointer(chip: HTMLElement | null) {
  const follow = (event: PointerEvent) => {
    if (chip) {
      chip.style.translate = `${event.clientX + 8}px ${event.clientY + 8}px`;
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
        "bg-popover text-popover-foreground pointer-events-none fixed top-0 left-0 z-50 max-w-60 -translate-full rounded px-2 py-1 text-xs shadow-lg",
        landing === undefined || landing?.type === "hours" ? "invisible" : ""
      )}
      ref={followPointer}
    >
      <div className="truncate">{title || "(No title)"}</div>
      {dates ? (
        <div className="text-muted-foreground whitespace-nowrap">
          {formatAllDayWhen(dates.first, dates.last)}
        </div>
      ) : null}
    </div>
  );
}
