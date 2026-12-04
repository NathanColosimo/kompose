import type { WorkoutActivity } from "@kompose/state/atoms/day-data";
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
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { DetailList } from "../detail-list";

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

/** A workout's numbers and heart rate zones, opened from its block. */
export function WorkoutDetails({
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
              {/* Zone 5 first, as WHOOP lists them. */}
              {[...zones].reverse().map(({ share, time: zoneTime, zone }) => (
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
