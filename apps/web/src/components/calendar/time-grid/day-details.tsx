import type { DayMetrics } from "@kompose/state/atoms/day-data";
import { formatDuration } from "@kompose/state/temporal-utils";
import type { LucideIcon } from "lucide-react";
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

const wholeNumber = (value: number) => Math.round(value).toLocaleString();

interface DetailRow {
  /** Null for recovery, which shows its colored dot instead. */
  icon: LucideIcon | null;
  label: string;
  metric: keyof DayMetrics;
  /** The day's target for the metric, shown after it: "1,850 / 2,000". */
  target?: keyof DayMetrics;
  unit?: string;
  value: (value: number) => string;
}

/**
 * Every metric a day can have, in groups: how the body did, energy in and
 * out, then what was eaten. A row shows only when its number exists.
 */
const DETAIL_GROUPS: DetailRow[][] = [
  [
    {
      icon: null,
      label: "Recovery",
      metric: "recovery_score",
      value: (value) => `${Math.round(value)}%`,
    },
    {
      icon: Activity,
      label: "Strain",
      metric: "strain",
      value: (value) => value.toFixed(1),
    },
    {
      icon: Moon,
      label: "Sleep score",
      metric: "sleep_performance",
      value: (value) => `${Math.round(value)}%`,
    },
    {
      icon: Timer,
      label: "Time asleep",
      metric: "sleep_duration_min",
      value: formatDuration,
    },
  ],
  [
    {
      icon: Flame,
      label: "Calories burned",
      metric: "energy_burned_kcal",
      value: wholeNumber,
    },
    {
      icon: Utensils,
      label: "Calories eaten",
      metric: "energy_eaten_kcal",
      target: "energy_target_kcal",
      value: wholeNumber,
    },
    {
      icon: Footprints,
      label: "Steps",
      metric: "steps",
      value: wholeNumber,
    },
  ],
  [
    {
      icon: Beef,
      label: "Protein",
      metric: "protein_g",
      target: "protein_target_g",
      unit: "g",
      value: wholeNumber,
    },
    {
      icon: Wheat,
      label: "Carbs",
      metric: "carbohydrates_g",
      target: "carbohydrates_target_g",
      unit: "g",
      value: wholeNumber,
    },
    {
      icon: Droplet,
      label: "Fat",
      metric: "fat_g",
      target: "fat_target_g",
      unit: "g",
      value: wholeNumber,
    },
  ],
];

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
  const groups = DETAIL_GROUPS.map((group) =>
    group.flatMap((row) => {
      const value = metrics[row.metric];
      return value === undefined
        ? []
        : [
            {
              ...row,
              amount: value,
              goal: row.target ? metrics[row.target] : undefined,
            },
          ];
    })
  ).filter((group) => group.length > 0);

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
        <Fragment key={group[0]?.metric}>
          {index > 0 ? <Separator /> : null}
          <dl className="flex flex-col gap-0.5">
            {group.map(
              ({ amount, goal, icon: Icon, label, metric, unit, value }) => (
                <div className="flex h-7 items-center gap-2 px-1" key={metric}>
                  <dt className="text-muted-foreground flex flex-1 items-center gap-2">
                    <span className="flex size-3.5 shrink-0 items-center justify-center">
                      {Icon ? (
                        <Icon className="size-3.5" />
                      ) : (
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            recoveryColor(amount)
                          )}
                        />
                      )}
                    </span>
                    {label}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {value(amount)}
                    {goal === undefined ? null : (
                      <span className="text-muted-foreground font-normal">
                        {" / "}
                        {value(goal)}
                      </span>
                    )}
                    {unit ? (
                      <span className="text-muted-foreground font-normal">
                        {unit}
                      </span>
                    ) : null}
                  </dd>
                </div>
              )
            )}
          </dl>
        </Fragment>
      ))}
    </div>
  );
}
