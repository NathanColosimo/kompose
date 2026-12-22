"use client";

import { pluginName } from "@kompose/plugins";
import type { PositionedWorkout } from "@kompose/state/day-items";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { memo } from "react";
import { cn } from "@/lib/utils";
import { BlockContent } from "./block-content";
import {
  WORKOUT_COLOR,
  WORKOUT_STAT_ICONS,
  WorkoutPopover,
} from "./workout-details";

export const WorkoutEvent = memo(function WorkoutEventInner({
  details,
  pluginId,
  title,
  start: workoutStart,
  end: workoutEnd,
  segmentStart: clampedStart,
  segmentEnd: clampedEnd,
  uncoveredMinutes,
}: PositionedWorkout & { uncoveredMinutes: number }) {
  const durationMinutes = clampedEnd
    .since(clampedStart)
    .total({ unit: "minutes" });
  const label = title || "Workout";
  const blockDetails = workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));

  return (
    <div className="h-full pt-px" title={label}>
      <WorkoutPopover
        details={details}
        end={workoutEnd}
        source={pluginName(pluginId)}
        start={workoutStart}
        title={label}
      >
        <button
          className={cn(
            "event-surface focus-visible:ring-ring/60 block h-full w-full cursor-pointer overflow-clip rounded-[5px] pr-1.5 pl-2 text-left outline-none focus-visible:ring-2",
            Math.min(durationMinutes, uncoveredMinutes) < 30 ? "py-0" : "py-1",
            clampedStart.equals(workoutStart) ? "" : "rounded-t-none border-t-0"
          )}
          style={WORKOUT_COLOR}
          type="button"
        >
          <BlockContent
            details={blockDetails}
            end={clampedEnd}
            shownEnd={workoutEnd}
            shownStart={workoutStart}
            start={clampedStart}
            title={label}
            uncoveredMinutes={uncoveredMinutes}
          />
        </button>
      </WorkoutPopover>
    </div>
  );
});
