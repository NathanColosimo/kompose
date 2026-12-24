"use client";

import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { formatClockTime } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { memo } from "react";
import { formatHourLabel } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { getHoursRange } from "./slot-utils";

/** Pixels, not rem, to stay aligned with the PIXELS_PER_HOUR grid. */
const hourStyle = { height: PIXELS_PER_HOUR };

/** The pill's height at the usual text size: it hides a label this close. */
const NOW_PILL_HEIGHT = 18;

interface TimeGutterProps {
  className?: string;
  /** Whether today is one of the days shown, which puts the time in the gutter. */
  showsNow: boolean;
}

export const TimeGutter = memo(function TimeGutterInner({
  className,
  showsNow,
}: TimeGutterProps) {
  const hours = getHoursRange();
  const labelOffset = PIXELS_PER_HOUR / 2;
  const now = useAtomValue(nowZonedDateTimeAtom);
  const nowTop = (now.hour + now.minute / 60) * PIXELS_PER_HOUR;
  const isUnderPill = (hour: number) =>
    showsNow && Math.abs(hour * PIXELS_PER_HOUR - nowTop) < NOW_PILL_HEIGHT;

  return (
    <div
      className={cn(
        "phone:w-12 relative flex w-16 shrink-0 flex-col",
        className
      )}
    >
      {hours.map((hour) => (
        <div
          className={cn(
            "text-muted-foreground text-2xs phone:pr-1.5 relative flex justify-end pr-2 tabular-nums",
            hour === 0 ? "items-start" : "items-center"
          )}
          key={hour}
          style={hourStyle}
        >
          <span style={{ transform: `translateY(-${labelOffset}px)` }}>
            {hour === 0 || isUnderPill(hour) ? "" : formatHourLabel(hour)}
          </span>
        </div>
      ))}
      {showsNow ? (
        <span
          className="bg-now text-now-foreground text-2xs absolute right-1 flex h-4.5 items-center rounded-full px-1.5 font-medium tabular-nums"
          style={{
            // Kept whole in the gutter in the first and last minutes of the day.
            top: `clamp(0px, ${nowTop}px - 0.5625rem, ${hours.length * PIXELS_PER_HOUR}px - 1.125rem)`,
          }}
        >
          {formatClockTime(now)}
        </span>
      ) : null}
    </div>
  );
});
