"use client";

import type { WorkoutActivity } from "@kompose/state/atoms/day-data";
import type { ItemLayout } from "@kompose/state/collision-utils";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { Activity, Flame } from "lucide-react";
import { memo } from "react";
import { Temporal } from "temporal-polyfill";
import {
  isoStringToZonedDateTime,
  minutesFromMidnight,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import {
  BLOCK_RAISE_CLASS,
  blockHorizontalStyle,
  blockStackStyle,
} from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";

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

/** A workout's strain and calories burned, as block details. */
function workoutDetails({
  energyBurnedKcal,
  strain,
}: WorkoutActivity["details"]): BlockDetail[] {
  const calories =
    energyBurnedKcal === undefined ? null : Math.round(energyBurnedKcal);
  return [
    strain === null
      ? null
      : {
          icon: Activity,
          label: `Strain ${strain.toFixed(1)}`,
          short: strain.toFixed(1),
        },
    calories === null
      ? null
      : {
          icon: Flame,
          label: `${calories.toLocaleString()} calories`,
          short: String(calories),
        },
  ].filter((detail) => detail !== null);
}

/**
 * Renders a workout as a timed event block on the calendar grid.
 * Clamps to the column's day boundaries so cross-midnight workouts render
 * correctly in both day columns.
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

  const label = title || "Workout";
  const blockDetails = workoutDetails(details);

  return (
    <div
      className={`bg-background pointer-events-auto absolute rounded-md p-px ${BLOCK_RAISE_CLASS}`}
      style={{
        ...blockHorizontalStyle(layout),
        height: `${height}px`,
        top: `${top}px`,
        ...blockStackStyle(layout?.zIndex),
      }}
      title={[
        `${source} workout: ${label}`,
        formatTimeRange(workoutStart, workoutEnd),
        ...blockDetails.map((detail) => detail.label),
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <div
        className={cn(
          "event-surface h-full overflow-hidden rounded-[5px] pr-1.5 pl-2",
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
      </div>
    </div>
  );
});
