"use client";

import type { SleepSegment } from "@kompose/state/day-items";
import {
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { formatDuration, formatTimeRange } from "@kompose/state/temporal-utils";
import { Moon } from "lucide-react";
import { memo } from "react";
import { PIXELS_PER_HOUR } from "../constants";

/** Sleep stays behind collision-positioned events. */
export const SleepBand = memo(function SleepBandInner({
  sleep,
}: {
  sleep: SleepSegment;
}) {
  const { asleepMinutes, end, isNap, segmentStart, start } = sleep;
  const startMinutes = minutesFromMidnight(segmentStart);
  const durationMinutes = segmentEndMinutes(sleep) - startMinutes;
  // A nap across the hour that clocks repeat can end, by the clock, before
  // it started.
  if (durationMinutes <= 0) {
    return null;
  }

  const top = (startMinutes / 60) * PIXELS_PER_HOUR;
  const height = (durationMinutes / 60) * PIXELS_PER_HOUR;

  // For overnight sleep split across midnight, show label on the larger
  // chunk only. Naps are short and always show their label.
  const totalInBedMinutes = Math.round(
    end.since(start).total({ unit: "minutes" })
  );
  const isLargerSegment = isNap || durationMinutes >= totalInBedMinutes / 2;

  return (
    <div
      className="bg-sleep/8 dark:bg-sleep/15 pointer-events-none absolute inset-x-0 rounded-sm"
      style={{
        height: `${height}px`,
        top: `${top}px`,
        zIndex: 0,
      }}
    >
      {isLargerSegment ? (
        <div className="@container flex h-full items-center justify-center overflow-hidden p-1.5">
          <div className="bg-background/75 text-sleep-foreground flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] leading-[14px] backdrop-blur-sm">
            <Moon aria-hidden className="size-3 shrink-0" />
            <span className="truncate">
              <span className="font-medium">
                {formatDuration(asleepMinutes ?? totalInBedMinutes)}
              </span>{" "}
              {isNap ? "nap" : "asleep"}
              <span className="@max-[13rem]:hidden">
                {" "}
                · {formatTimeRange(start, end)}
              </span>
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
});
