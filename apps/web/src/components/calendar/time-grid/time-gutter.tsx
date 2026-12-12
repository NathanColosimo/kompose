"use client";

import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { formatClockTime } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { memo } from "react";
import { formatHourLabel } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { calendarRangeAtom } from "@/state/calendar-navigation";
import { PIXELS_PER_HOUR } from "../constants";
import { getHoursRange } from "./slot-utils";

/** Pixels, not rem, to stay aligned with the PIXELS_PER_HOUR grid. */
const hourStyle = { height: PIXELS_PER_HOUR };

const PILL_HEIGHT = 18;

export const TimeGutter = memo(function TimeGutterInner() {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const { days } = useAtomValue(calendarRangeAtom);
  const today = now.toPlainDate();
  const nowTop = days.some((day) => day.equals(today))
    ? (now.hour + now.minute / 60) * PIXELS_PER_HOUR
    : null;
  const hours = getHoursRange();
  const labelOffset = PIXELS_PER_HOUR / 2;

  return (
    <div className="relative flex w-16 shrink-0 flex-col border-r">
      {hours.map((hour) => (
        <div
          className={cn(
            "text-muted-foreground relative flex justify-end pr-2 text-[11px] tabular-nums",
            hour === 0 ? "items-start" : "items-center"
          )}
          key={hour}
          style={hourStyle}
        >
          <span style={{ transform: `translateY(-${labelOffset}px)` }}>
            {hour === 0 ||
            (nowTop !== null &&
              Math.abs(hour * PIXELS_PER_HOUR - nowTop) < PILL_HEIGHT)
              ? null
              : formatHourLabel(hour)}
          </span>
        </div>
      ))}
      {nowTop === null ? null : (
        <time
          className="bg-destructive text-destructive-foreground absolute right-1 flex items-center rounded-full px-1.5 text-[11px] font-medium tabular-nums"
          style={{
            height: PILL_HEIGHT,
            top: `clamp(0px, ${nowTop - PILL_HEIGHT / 2}px, 100% - ${PILL_HEIGHT}px)`,
          }}
        >
          {formatClockTime(now)}
        </time>
      )}
    </div>
  );
});
