import type { ItemsByDay } from "@kompose/state/day-items";
import {
  dayItemsInOrder,
  daySegment,
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { STAND_IN_ID_PREFIX } from "@kompose/state/hooks/use-google-event-mutations";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { memo, useEffect, useRef } from "react";
import type { Temporal } from "temporal-polyfill";
import { pickerDateToTemporal } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { BlockContent } from "../events/block-content";
import { newItemAtom } from "./create-form-shared";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  useEventCreation,
} from "./use-event-creation";

/**
 * What the open form would make now, or else the hours pressed or dragged. A
 * hook, so the compiler keeps the times while other fields are typed in.
 */
function usePreviewTimes(
  start: Temporal.ZonedDateTime | null,
  end: Temporal.ZonedDateTime | null
) {
  const newItem = useAtomValue(newItemAtom);
  if (!start) {
    return null;
  }
  if (!newItem) {
    return end && { end, start };
  }
  if (!(newItem.startDate && newItem.startTime)) {
    return null;
  }
  const itemStart = pickerDateToTemporal(newItem.startDate).toZonedDateTime({
    plainTime: newItem.startTime,
    timeZone: start.timeZoneId,
  });
  return {
    end: itemStart.add({ minutes: newItem.durationMinutes }),
    start: itemStart,
  };
}

export const CreationPreview = memo(function CreationPreviewComponent({
  columnDate,
  items,
}: {
  columnDate: Temporal.PlainDate;
  items: ItemsByDay;
}) {
  const { state, actions } = useEventCreation();
  const { endDateTime, hoverDateTime, popover, startDateTime } = state;
  const newItem = useAtomValue(newItemAtom);
  const previewRef = useRef<HTMLDivElement>(null);

  const shown = usePreviewTimes(startDateTime, endDateTime);
  const segment =
    shown &&
    daySegment(shown.start, shown.end, columnDate, shown.start.timeZoneId);

  // The form opens beside it, on the day it starts.
  const isPopoverPreview =
    popover !== null && shown?.start.toPlainDate().equals(columnDate);
  useEffect(() => {
    if (isPopoverPreview && previewRef.current) {
      actions.setPreviewElement(previewRef.current);
    }
  }, [isPopoverPreview, actions]);

  if (!startDateTime && hoverDateTime?.toPlainDate().equals(columnDate)) {
    // What a click creates.
    return (
      <div
        aria-hidden
        className="border-primary/30 bg-primary/5 pointer-events-none absolute inset-x-0 z-10 mx-0.5 rounded-md border transition-all"
        style={{
          height: (DEFAULT_EVENT_DURATION_MINUTES / 60) * PIXELS_PER_HOUR,
          top: (minutesFromMidnight(hoverDateTime) / 60) * PIXELS_PER_HOUR,
        }}
      />
    );
  }
  if (!(shown && segment)) {
    return null;
  }
  const day = columnDate.toString();
  // While it's being saved, the event itself is there.
  if (
    newItem &&
    items.timed
      .get(day)
      ?.some(({ source }) => source.event.id.startsWith(STAND_IN_ID_PREFIX))
  ) {
    return null;
  }

  const top = minutesFromMidnight(segment.segmentStart);
  const bottom = segmentEndMinutes(segment);
  // Beside what is there already, which stays readable.
  const isHalf = dayItemsInOrder(day, items).some(
    ({ item }) =>
      "segmentStart" in item &&
      minutesFromMidnight(item.segmentStart) < bottom &&
      segmentEndMinutes(item) > top
  );

  return (
    <div
      aria-hidden
      className={cn(
        "border-primary/50 pointer-events-none absolute right-0 z-10 mx-0.5 overflow-clip rounded-md border-2 bg-[var(--block-fill)] [--block-fill:color-mix(in_srgb,var(--primary)_15%,var(--background))]",
        isHalf ? "left-1/2" : "left-0"
      )}
      ref={previewRef}
      style={{
        // Keep short previews aligned to a 15-minute slot height (20px).
        height: Math.max(((bottom - top) / 60) * PIXELS_PER_HOUR, 20),
        top: (top / 60) * PIXELS_PER_HOUR,
      }}
    >
      {newItem?.title ? (
        <div className={cn("h-full px-1.5", bottom - top >= 30 && "py-[3px]")}>
          <BlockContent
            end={segment.segmentEnd}
            shownEnd={shown.end}
            shownStart={shown.start}
            start={segment.segmentStart}
            title={newItem.title}
          />
        </div>
      ) : (
        // What a drag will create, as it grows: "1:00 – 2:30 PM".
        <span className="text-foreground/80 block px-1.5 text-[11px] leading-[18px] tabular-nums">
          {formatTimeRange(shown.start, shown.end)}
        </span>
      )}
    </div>
  );
});

CreationPreview.displayName = "CreationPreview";
