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

/** About an hour label's height, so the pill hides the one it would cover. */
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
            "text-muted-foreground phone:pr-1.5 relative flex justify-end pr-2 text-[11px] tabular-nums",
            hour === 0 ? "items-start" : "items-center"
          )}
          key={hour}
          style={hourStyle}
        >
          <span
            className={isUnderPill(hour) ? "hour-under-now" : undefined}
            style={{ transform: `translateY(-${labelOffset}px)` }}
          >
            {hour === 0 ? "" : formatHourLabel(hour)}
          </span>
        </div>
      ))}
      {showsNow ? (
        <span
          className="now-label bg-now text-now-foreground absolute right-1 flex items-center rounded-full px-1.5 text-[11px] font-medium tabular-nums"
          style={{
            height: NOW_PILL_HEIGHT,
            // Kept whole in the gutter in the first and last minutes of the day.
            top: Math.min(
              Math.max(nowTop - NOW_PILL_HEIGHT / 2, 0),
              hours.length * PIXELS_PER_HOUR - NOW_PILL_HEIGHT
            ),
          }}
        >
          {formatClockTime(now)}
        </span>
      ) : null}
    </div>
  );
});
