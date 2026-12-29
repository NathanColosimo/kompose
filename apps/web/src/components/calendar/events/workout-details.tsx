import type { WorkoutActivity } from "@kompose/state/atoms/day-data";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import type { WorkoutStatKey } from "@kompose/state/workout-stats";
import { heartRateZones, workoutStats } from "@kompose/state/workout-stats";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Flame,
  Heart,
  HeartPulse,
  Mountain,
  Route,
} from "lucide-react";
import type { ReactElement } from "react";
import { useId, useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { useEditorPlace } from "@/hooks/use-editor-place";
import { returnFocus } from "@/lib/popover-trigger";
import { cn } from "@/lib/utils";
import { DetailList } from "../detail-list";
import { eventColor } from "./block-content";
import { BlockMenuTrigger } from "./block-menu-trigger";

export const WORKOUT_COLOR = eventColor("var(--workout)");

/** Each workout number's icon, on its block and in its popover. */
export const WORKOUT_STAT_ICONS: Record<WorkoutStatKey, LucideIcon> = {
  averageHeartRate: Heart,
  distance: Route,
  elevationGain: Mountain,
  energyBurned: Flame,
  maxHeartRate: HeartPulse,
  strain: Activity,
};

/** WHOOP's zone colors, from resting gray to red at zone 5. */
const ZONE_COLORS = [
  "bg-muted-foreground/50",
  "bg-sky-400",
  "bg-emerald-500",
  "bg-amber-400",
  "bg-orange-500",
  "bg-red-500",
];

/**
 * A workout's numbers and heart rate zones, opened from `children` (its
 * block, or its agenda row).
 */
export function WorkoutPopover({
  children,
  details,
  end,
  source,
  start,
  title,
}: {
  children: ReactElement;
  details: WorkoutActivity["details"];
  end: Temporal.ZonedDateTime;
  /** The plugin that recorded it, such as "WHOOP". */
  source: string;
  start: Temporal.ZonedDateTime;
  title: string;
}) {
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const place = useEditorPlace(open, trigger);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <BlockMenuTrigger trigger={trigger}>{children}</BlockMenuTrigger>
      <PopoverContent
        align="start"
        aria-labelledby={titleId}
        className="max-h-(--radix-popover-content-available-height) w-64 gap-0 overflow-y-auto p-1.5"
        collisionPadding={8}
        onCloseAutoFocus={(event) => returnFocus(event, trigger.current)}
        // Focus stays on the trigger, and its text names the workout.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}
        {...place}
      >
        <WorkoutDetails
          details={details}
          source={source}
          time={formatTimeRange(start, end)}
          title={title}
          titleId={titleId}
        />
      </PopoverContent>
    </Popover>
  );
}

function WorkoutDetails({
  details,
  source,
  time,
  title,
  titleId,
}: {
  details: WorkoutActivity["details"];
  /** The plugin that recorded it, such as "WHOOP". */
  source: string;
  /** Its time range, such as "12:24 – 1:37 PM". */
  time: string;
  title: string;
  /** Names the popover after the workout. */
  titleId: string;
}) {
  const stats = workoutStats(details);
  const zones = heartRateZones(details);

  return (
    <div className="flex flex-col gap-2">
      <div className="px-1 pt-0.5">
        <p className="text-sm font-medium" id={titleId}>
          {title}
        </p>
        <p className="text-muted-foreground text-xs">
          {time} · {source}
        </p>
      </div>
      {stats.length > 0 ? (
        <>
          <Separator />
          <DetailList
            rows={stats.map(({ key, name, value }) => {
              const Icon = WORKOUT_STAT_ICONS[key];
              return {
                icon: <Icon className="size-3.5" />,
                key,
                label: name,
                value,
              };
            })}
          />
        </>
      ) : null}
      {zones ? (
        <>
          <Separator />
          <div className="flex flex-col gap-1 px-1 pb-1">
            <p className="text-muted-foreground text-xs">Heart rate zones</p>
            <ol className="flex flex-col gap-1">
              {zones.map(({ share, time: zoneTime, zone }) => (
                <li className="flex h-5 items-center gap-2 text-xs" key={zone}>
                  <span className="text-muted-foreground w-11 shrink-0">
                    Zone {zone}
                  </span>
                  <span className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
                    <span
                      className={cn(
                        "block h-full rounded-full",
                        ZONE_COLORS[zone]
                      )}
                      style={{ width: `${share * 100}%` }}
                    />
                  </span>
                  <span className="w-12 shrink-0 text-right font-medium tabular-nums">
                    {zoneTime}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </>
      ) : null}
    </div>
  );
}
