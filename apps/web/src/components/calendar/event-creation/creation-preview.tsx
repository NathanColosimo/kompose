"use client";

import type { ItemsByDay } from "@kompose/state/day-items";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { minutesFromMidnight } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { MINUTES_STEP } from "../dnd/helpers";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  useEventCreation,
} from "./use-event-creation";

interface CreationPreviewProps {
  columnDate: Temporal.PlainDate;
  items: ItemsByDay;
}

export const CreationPreview = memo(function CreationPreviewComponent({
  columnDate,
  items,
}: CreationPreviewProps) {
  const { state, actions, popoverTimes } = useEventCreation();
  const { isCreating, hoverDateTime, startDateTime, endDateTime } = state;
  const previewRef = useRef<HTMLDivElement>(null);

  const previewData = useMemo(() => {
    if (isCreating && startDateTime && endDateTime) {
      const startDate = startDateTime.toPlainDate();
      if (!startDate.equals(columnDate)) {
        return null;
      }
      return {
        end: endDateTime,
        start: startDateTime,
        type: "creating" as const,
      };
    }

    if (state.popover && popoverTimes) {
      const startDate = popoverTimes.start.toPlainDate();
      if (!startDate.equals(columnDate)) {
        return null;
      }
      return {
        end: popoverTimes.end,
        start: popoverTimes.start,
        type: "creating" as const,
      };
    }

    if (hoverDateTime && !isCreating) {
      const hoverDate = hoverDateTime.toPlainDate();
      if (!hoverDate.equals(columnDate)) {
        return null;
      }
      // The hover preview is what a click creates: from the hovered slot.
      return {
        end: hoverDateTime.add({ minutes: DEFAULT_EVENT_DURATION_MINUTES }),
        start: hoverDateTime,
        type: "hover" as const,
      };
    }

    return null;
  }, [
    isCreating,
    startDateTime,
    endDateTime,
    hoverDateTime,
    columnDate,
    state.popover,
    popoverTimes,
  ]);

  // Register preview element when popover should be shown (for positioning)
  const isPopoverPreview = previewData?.type === "creating" && state.popover;
  useEffect(() => {
    if (isPopoverPreview && previewRef.current) {
      actions.setPreviewElement(previewRef.current);
    }
    return () => {
      // Only clear if this was the one that set it
      if (isPopoverPreview) {
        actions.setPreviewElement(null);
      }
    };
  }, [isPopoverPreview, actions]);

  // What was there when the form opened. The event it saves shows before the
  // form closes, and the slot would slide aside for it.
  const [there, setThere] = useState(items);
  if (!isPopoverPreview && there !== items) {
    setThere(items);
  }

  if (!previewData) {
    return null;
  }

  const { type, start, end } = previewData;

  const startMinutes = minutesFromMidnight(start);
  const durationMinutes = Math.round(
    end.since(start).total({ unit: "minutes" })
  );
  const top = (startMinutes / 60) * PIXELS_PER_HOUR;
  // Keep short previews aligned to a 15-minute slot height (20px).
  const height = Math.max((durationMinutes / 60) * PIXELS_PER_HOUR, 20);
  // With the form open it takes the right half beside what's already there,
  // whose name and time it would cover. Not while it's still dragged.
  const day = columnDate.toString();
  const isTaken = (until: Temporal.ZonedDateTime) =>
    [there.timed, there.tasks, there.workouts].some((byDay) =>
      byDay
        .get(day)
        ?.some(
          ({ segmentEnd, segmentStart }) =>
            Temporal.ZonedDateTime.compare(segmentStart, until) < 0 &&
            Temporal.ZonedDateTime.compare(segmentEnd, start) > 0
        )
    );
  const isBeside = isPopoverPreview && isTaken(end);

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute right-0 mx-0.5 overflow-hidden rounded-md transition-all",
        // From a free slot it goes on under the next block's title. In a taken
        // one all of it would be under a block.
        type === "hover" && !isTaken(start.add({ minutes: MINUTES_STEP }))
          ? "-z-10"
          : "z-10",
        type === "hover"
          ? "border-primary/30 bg-primary/5 border"
          : "border-primary/50 bg-primary/15 border-2",
        // Its tint made solid, or a long name would run on under it.
        isBeside
          ? "left-1/2 bg-[color-mix(in_srgb,var(--primary)_15%,var(--background))]"
          : "left-0"
      )}
      ref={previewRef}
      style={{
        height: `${height}px`,
        top: `${top}px`,
      }}
    >
      {/* What a drag will create, as it grows: "1:00 – 2:30 PM". */}
      {type === "creating" ? (
        <span
          className={cn(
            "text-foreground/80 block px-1.5 text-[11px] leading-[18px] tabular-nums",
            !isBeside && "truncate"
          )}
        >
          {formatTimeRange(start, end)}
        </span>
      ) : null}
    </div>
  );
});

CreationPreview.displayName = "CreationPreview";
