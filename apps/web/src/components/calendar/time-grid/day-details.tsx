import type { DayMetrics } from "@kompose/state/atoms/day-data";
import { dayMetricGroups } from "@kompose/state/day-metrics";
import {
  Activity,
  Beef,
  Droplet,
  Flame,
  Footprints,
  Moon,
  Timer,
  Utensils,
  Wheat,
} from "lucide-react";
import { Fragment } from "react";
import type { Temporal } from "temporal-polyfill";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { DetailList } from "../detail-list";

/** Recovery score color: green (67-100), yellow (34-66), red (0-33) */
export function recoveryColor(score: number): string {
  if (score >= 67) {
    return "bg-emerald-500";
  }
  if (score >= 34) {
    return "bg-amber-400";
  }
  return "bg-red-500";
}

const ICONS = {
  Activity,
  Beef,
  Droplet,
  Flame,
  Footprints,
  Moon,
  Timer,
  Utensils,
  Wheat,
};

/** Every number of a day, opened from its header. */
export function DayDetails({
  date,
  metrics,
  titleId,
}: {
  date: Temporal.PlainDate;
  metrics: DayMetrics;
  /** Names the popover after the date. */
  titleId: string;
}) {
  const groups = dayMetricGroups(metrics);

  return (
    <div className="flex flex-col gap-2">
      <p className="px-1 pt-0.5 text-sm font-medium" id={titleId}>
        {date.toLocaleString(undefined, {
          day: "numeric",
          month: "long",
          weekday: "long",
        })}
      </p>
      {groups.map((group, index) => (
        <Fragment key={group[0]?.key}>
          {index > 0 ? <Separator /> : null}
          <DetailList
            rows={group.map(({ amount, icon, ...row }) => {
              const Icon = icon && ICONS[icon];
              return {
                ...row,
                icon: Icon ? (
                  <Icon className="size-3.5" />
                ) : (
                  <span
                    className={cn("size-2 rounded-full", recoveryColor(amount))}
                  />
                ),
              };
            })}
          />
        </Fragment>
      ))}
    </div>
  );
}
