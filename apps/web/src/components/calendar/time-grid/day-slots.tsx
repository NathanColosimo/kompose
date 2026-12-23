"use client";

import { memo, useCallback } from "react";
import { Temporal } from "temporal-polyfill";
import { PIXELS_PER_HOUR } from "../constants";
import { MINUTES_STEP } from "../dnd/helpers";

/** Pixels, not rem, so the day matches PIXELS_PER_HOUR at any font size. */
const dayStyle = { height: 24 * PIXELS_PER_HOUR };

interface DaySlotsProps {
  date: Temporal.PlainDate;
  onSlotDragMove?: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotHover?: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotLeave?: () => void;
  onSlotMouseDown?: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotMouseUp?: () => void;
  timeZone: string;
}

/**
 * A day's 15-minute slots, to press or drag over. One button: one for each slot
 * was a third of the page.
 */
export const DaySlots = memo(function DaySlotsInner({
  date,
  timeZone,
  onSlotHover,
  onSlotLeave,
  onSlotMouseDown,
  onSlotDragMove,
  onSlotMouseUp,
}: DaySlotsProps) {
  const getSnappedDateTimeFromPointer = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const column = event.currentTarget.closest(
        "[data-day-column]"
      ) as HTMLElement;
      const rect = column.getBoundingClientRect();
      const offsetY = Math.min(
        Math.max(event.clientY - rect.top, 0),
        rect.height
      );
      const minutesFromTop = (offsetY / PIXELS_PER_HOUR) * 60;
      // The 15-minute slot under the pointer, so a click starts where it lands.
      const snappedMinutes =
        Math.floor(minutesFromTop / MINUTES_STEP) * MINUTES_STEP;
      const clampedMinutes = Math.min(
        Math.max(snappedMinutes, 0),
        24 * 60 - MINUTES_STEP
      );
      const snappedHour = Math.floor(clampedMinutes / 60);
      const snappedMinute = clampedMinutes % 60;
      return Temporal.ZonedDateTime.from({
        day: date.day,
        hour: snappedHour,
        minute: snappedMinute,
        month: date.month,
        timeZone,
        year: date.year,
      });
    },
    [date, timeZone]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const snappedDateTime = getSnappedDateTimeFromPointer(e);
      if (e.buttons === 1 && onSlotDragMove) {
        onSlotDragMove(snappedDateTime);
        return;
      }
      if (e.buttons === 0 && onSlotHover) {
        onSlotHover(snappedDateTime);
      }
    },
    [getSnappedDateTimeFromPointer, onSlotDragMove, onSlotHover]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.button !== 0) {
        return;
      }
      e.preventDefault();
      onSlotMouseDown?.(getSnappedDateTimeFromPointer(e));
    },
    [getSnappedDateTimeFromPointer, onSlotMouseDown]
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.button !== 0) {
        return;
      }
      onSlotMouseUp?.();
    },
    [onSlotMouseUp]
  );

  return (
    // Mouse-only: keyboard and screen readers create through "c" or the
    // command bar (documents/hotkeys.md), not an empty day.
    <button
      aria-hidden
      // A tap would flash the whole day.
      className="block w-full [-webkit-tap-highlight-color:transparent]"
      data-calendar-slot
      onMouseDown={handleMouseDown}
      onMouseEnter={handleMouseMove}
      onMouseLeave={onSlotLeave}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={dayStyle}
      tabIndex={-1}
      type="button"
    />
  );
});
