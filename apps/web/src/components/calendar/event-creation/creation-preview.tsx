"use client";

import {
  daySegment,
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { memo, useEffect, useRef } from "react";
import type { Temporal } from "temporal-polyfill";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { BlockContent } from "../events/block-content";
import { TASK_CHECKBOX } from "../events/task-event";
import type { NewItemSlot } from "./create-form-shared";
import { newItemAtom } from "./create-form-shared";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  useEventCreation,
} from "./use-event-creation";

interface CreationPreviewProps {
  columnDate: Temporal.PlainDate;
}

export const CreationPreview = memo(function CreationPreviewComponent({
  columnDate,
}: CreationPreviewProps) {
  const { state, actions, slot } = useEventCreation();
  const { isCreating, hoverDateTime, startDateTime, endDateTime } = state;
  const previewRef = useRef<HTMLDivElement>(null);

  let shown: NewItemSlot | null = null;
  if (state.popover) {
    shown = slot;
  } else if (isCreating && startDateTime && endDateTime) {
    shown = { end: endDateTime, start: startDateTime };
  } else if (hoverDateTime) {
    // What a click creates: from the hovered slot.
    shown = {
      end: hoverDateTime.add({ minutes: DEFAULT_EVENT_DURATION_MINUTES }),
      start: hoverDateTime,
    };
  }
  const segment =
    shown && !shown.allDay
      ? daySegment(shown.start, shown.end, columnDate, shown.start.timeZoneId)
      : null;
  const startsHere = segment?.segmentStart === shown?.start;

  // Register preview element when popover should be shown (for positioning)
  const isPopoverPreview =
    state.popover !== null && segment !== null && startsHere;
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

  if (!(shown && segment)) {
    return null;
  }

  const isHover = shown.start === hoverDateTime;
  const startMinutes = minutesFromMidnight(segment.segmentStart);
  const top = (startMinutes / 60) * PIXELS_PER_HOUR;
  // Keep short previews aligned to a 15-minute slot height (20px).
  const height = Math.max(
    ((segmentEndMinutes(segment) - startMinutes) / 60) * PIXELS_PER_HOUR,
    20
  );

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute right-0 left-0 z-10 mx-0.5 rounded-md",
        // A slot being drawn keeps up with the pointer, and its form opens
        // beside where it ends.
        isHover
          ? "border-primary/30 bg-primary/5 border transition-all"
          : "border-primary/50 bg-primary/15 border-2"
      )}
      ref={previewRef}
      style={{
        height: `${height}px`,
        top: `${top}px`,
      }}
    >
      {!isHover && startsHere ? (
        <SlotContent isShort={height <= 20} segment={segment} slot={shown} />
      ) : null}
    </div>
  );
});

/**
 * What will be created, as a drag or the form changes it. A title stands where
 * it will in the item's block.
 */
function SlotContent({
  isShort,
  segment,
  slot,
}: {
  isShort: boolean;
  segment: NonNullable<ReturnType<typeof daySegment>>;
  slot: NewItemSlot;
}) {
  const { isTask, title } = useAtomValue(newItemAtom);
  return title ? (
    <div
      className={cn(
        // The slot's tint made solid: the title could lie on another one.
        "@container flex h-full gap-1.5 rounded-sm bg-(--block-fill) pr-1.5 [--block-fill:color-mix(in_srgb,var(--primary)_15%,var(--background))]",
        isTask ? "pl-1" : "pl-1.5",
        isShort ? "items-center" : "items-start pt-1"
      )}
    >
      {isTask ? (
        <span className={cn(TASK_CHECKBOX, isShort ? "" : "mt-px")}>
          <Checkbox className="border-foreground/60 size-3.5" tabIndex={-1} />
        </span>
      ) : null}
      <div className="h-full min-w-0 flex-1">
        <BlockContent
          end={segment.segmentEnd}
          shownEnd={slot.end}
          shownStart={slot.start}
          start={segment.segmentStart}
          title={title}
        />
      </div>
    </div>
  ) : (
    <span className="text-foreground/80 block truncate px-1.5 text-[11px] leading-[18px] tabular-nums">
      {formatTimeRange(slot.start, slot.end)}
    </span>
  );
}

CreationPreview.displayName = "CreationPreview";
