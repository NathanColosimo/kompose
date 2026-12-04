"use client";

import type { WorkoutActivity } from "@kompose/state/atoms/day-data";
import type { ItemLayout } from "@kompose/state/collision-utils";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { memo, useId } from "react";
import { Temporal } from "temporal-polyfill";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  isoStringToZonedDateTime,
  minutesFromMidnight,
} from "@/lib/temporal-utils";
import { useIsMobile } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import {
  BLOCK_RAISE_CLASS,
  blockHorizontalStyle,
  blockStackStyle,
} from "../event-position";
import { BlockContent, eventColor } from "./block-content";
import { WORKOUT_STAT_ICONS, WorkoutDetails } from "./workout-details";

const WORKOUT_COLOR = eventColor("var(--workout)");

interface WorkoutEventProps {
  /** Calendar date this column represents — used for clamping cross-day workouts */
  columnDate: Temporal.PlainDate;
  details: WorkoutActivity["details"];
  end: string;
  layout?: ItemLayout;
  /** The name of the plugin that recorded it, such as "WHOOP". */
  source: string;
  start: string;
  timeZone: string;
  /** The provider's name for it, such as its sport. */
  title: string | null;
}

/**
 * Renders a workout as a timed event block on the calendar grid.
 * Clamps to the column's day boundaries so cross-midnight workouts render
 * correctly in both day columns. A click opens all of its numbers.
 */
export const WorkoutEvent = memo(function WorkoutEventInner({
  details,
  source,
  title,
  start,
  end,
  timeZone,
  columnDate,
  layout,
}: WorkoutEventProps) {
  const workoutStart = isoStringToZonedDateTime(start, timeZone);
  const workoutEnd = isoStringToZonedDateTime(end, timeZone);

  const dayStart = columnDate.toZonedDateTime({
    plainTime: Temporal.PlainTime.from("00:00"),
    timeZone,
  });
  const dayEnd = dayStart.add({ days: 1 });

  const clampedStart =
    Temporal.ZonedDateTime.compare(workoutStart, dayStart) < 0
      ? dayStart
      : workoutStart;
  const clampedEnd =
    Temporal.ZonedDateTime.compare(workoutEnd, dayEnd) > 0
      ? dayEnd
      : workoutEnd;

  const startMinutes = minutesFromMidnight(clampedStart);
  const rawEndMinutes = minutesFromMidnight(clampedEnd);
  const endMinutes =
    rawEndMinutes === 0 && startMinutes > 0 ? 1440 : rawEndMinutes;
  const durationMinutes = Math.max(15, endMinutes - startMinutes);

  const top = (startMinutes / 60) * PIXELS_PER_HOUR;
  const height = Math.max(20, (durationMinutes / 60) * PIXELS_PER_HOUR);

  const titleId = useId();
  const narrowWindow = useIsMobile();
  const label = title || "Workout";
  const blockDetails = workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));

  return (
    <div
      className={cn(
        "bg-background pointer-events-auto absolute rounded-md p-px",
        BLOCK_RAISE_CLASS,
        "has-[:focus-visible]:z-50 has-[[data-state=open]]:z-50"
      )}
      style={{
        ...blockHorizontalStyle(layout),
        height: `${height}px`,
        top: `${top}px`,
        ...blockStackStyle(layout?.zIndex),
      }}
    >
      <Popover>
        <PopoverTrigger
          className={cn(
            "event-surface focus-visible:ring-ring/60 block h-full w-full cursor-pointer overflow-hidden rounded-[5px] pr-1.5 pl-2 text-left outline-none focus-visible:ring-2",
            Math.min(
              durationMinutes,
              layout?.uncoveredMinutes ?? durationMinutes
            ) < 30
              ? "py-0"
              : "py-1"
          )}
          style={WORKOUT_COLOR}
        >
          <BlockContent
            details={blockDetails}
            end={clampedEnd}
            shownEnd={workoutEnd}
            shownStart={workoutStart}
            start={clampedStart}
            title={label}
            uncoveredMinutes={layout?.uncoveredMinutes}
          />
        </PopoverTrigger>
        <PopoverContent
          align={narrowWindow ? "center" : "start"}
          aria-labelledby={titleId}
          className="max-h-(--radix-popover-content-available-height) w-64 gap-0 overflow-y-auto p-1.5"
          collisionPadding={8}
          // Focus stays on the block, and its text names the workout.
          onOpenAutoFocus={(event) => event.preventDefault()}
          side={narrowWindow ? "bottom" : "right"}
        >
          <WorkoutDetails
            details={details}
            source={source}
            time={formatTimeRange(workoutStart, workoutEnd)}
            title={label}
            titleId={titleId}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
});
