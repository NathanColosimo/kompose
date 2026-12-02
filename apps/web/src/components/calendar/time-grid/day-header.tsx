"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { DayMetrics } from "@kompose/state/atoms/day-data";
import {
  describeDayMetrics,
  shortCalories,
} from "@kompose/state/atoms/day-data";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react";
import { Activity, Flame, Moon, Utensils } from "lucide-react";
import type { ReactNode } from "react";
import { memo, useId } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { DayDetails, recoveryColor } from "./day-details";

interface DayHeaderProps {
  date: Temporal.PlainDate;
  /** The day's numbers from the user's plugins, such as its recovery score. */
  metrics?: DayMetrics;
  /** Every header keeps the stats row, so they all have the same height. */
  showStatsRow: boolean;
  width: string;
}

/** One number in the header, after its icon. */
function HeaderItem({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  return (
    <span aria-hidden className={cn("flex items-center", className)}>
      {children}
    </span>
  );
}

/**
 * A day's calories. Two of them fit beside the date in full ("2301") only in
 * a wide day column, so with `canShorten` a narrower column shows thousands
 * ("2.3k"). The header is the container that decides, so every day of a view
 * shows the same form.
 */
function Calories({
  canShorten,
  icon: Icon,
  value,
}: {
  canShorten: boolean;
  icon: LucideIcon;
  value: number;
}) {
  return (
    <HeaderItem className="gap-px">
      <Icon className="size-2.5" />
      <span className={canShorten ? "@max-[150px]/day:hidden" : ""}>
        {Math.round(value)}
      </span>
      {canShorten ? (
        <span className="hidden @max-[150px]/day:inline">
          {shortCalories(value)}
        </span>
      ) : null}
    </HeaderItem>
  );
}

/**
 * A row of header numbers. An item that doesn't fit the column wraps out of
 * sight, the last one first. The icons and gaps are small so a row's usual
 * items fit the narrowest day column.
 */
const ITEM_ROW =
  "text-muted-foreground flex h-4 min-w-0 flex-wrap items-center gap-x-1.5 overflow-hidden text-[11px] tabular-nums";

export const DayHeader = memo(function DayHeaderInner({
  date,
  metrics,
  showStatsRow,
  width,
}: DayHeaderProps) {
  const isTodayHighlight = useAtomValue(todayPlainDateAtom).equals(date);
  const titleId = useId();
  const description = metrics ? describeDayMetrics(metrics).join(", ") : "";
  const burned = metrics?.energy_burned_kcal;
  const eaten = metrics?.energy_eaten_kcal;

  const content = (
    <>
      <span className="flex h-6 items-center gap-1.5">
        <span
          className={cn(
            "text-sm",
            isTodayHighlight
              ? "text-foreground font-medium"
              : "text-muted-foreground"
          )}
        >
          {date.toLocaleString(undefined, { weekday: "short" })}
        </span>
        <span
          className={cn(
            "text-sm font-medium tabular-nums",
            // Today's circle is drawn behind the number and takes no width,
            // so today's column has the same room for calories as the rest.
            isTodayHighlight
              ? "text-primary-foreground dark:text-foreground before:bg-primary dark:before:bg-foreground/15 relative z-0 min-w-[2ch] text-center before:absolute before:top-1/2 before:left-1/2 before:-z-10 before:size-[1.375rem] before:-translate-1/2 before:rounded-full"
              : ""
          )}
        >
          {date.day}
        </span>
        {/* Calories burned, then eaten. They sit close, so that both fit
            beside today's date, which is wider in bold. */}
        <span className={cn(ITEM_ROW, "-ml-0.5 flex-1 gap-x-0.5")}>
          {burned === undefined ? null : (
            <Calories
              canShorten={eaten !== undefined}
              icon={Flame}
              value={burned}
            />
          )}
          {eaten === undefined ? null : (
            <Calories
              canShorten={burned !== undefined}
              icon={Utensils}
              value={eaten}
            />
          )}
        </span>
      </span>

      {/* After the date, so a screen reader names the day first. */}
      {description ? <span className="sr-only">{description}</span> : null}
      {showStatsRow ? (
        // Recovery, strain and the sleep score, at the width of their usual
        // widest values: "99%", "21.0" and "100%".
        <span className={ITEM_ROW}>
          {metrics?.recovery_score === undefined ? null : (
            <HeaderItem className="min-w-[calc(3ch+0.5rem)] gap-0.5">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  recoveryColor(metrics.recovery_score)
                )}
              />
              {metrics.recovery_score}%
            </HeaderItem>
          )}
          {metrics?.strain === undefined ? null : (
            <HeaderItem className="min-w-[calc(3ch+0.75rem)] gap-0.5">
              <Activity className="size-2.5" />
              {metrics.strain.toFixed(1)}
            </HeaderItem>
          )}
          {metrics?.sleep_performance === undefined ? null : (
            <HeaderItem className="min-w-[calc(4ch+0.75rem)] gap-0.5">
              <Moon className="size-2.5" />
              {Math.round(metrics.sleep_performance)}%
            </HeaderItem>
          )}
        </span>
      ) : null}
    </>
  );
  const className = cn(
    "border-border @container/day flex shrink-0 flex-col justify-center gap-0.5 border-r px-2.5 text-left last:border-r-0",
    showStatsRow ? "h-[3.75rem]" : "h-12",
    isTodayHighlight ? "bg-foreground/[0.03]" : ""
  );
  const style = { scrollSnapAlign: "start", width } as const;

  if (!metrics) {
    return (
      <div className={className} style={style}>
        {content}
      </div>
    );
  }
  // A click opens every number of the day; the header has room for a few.
  // Focus stays on the header, whose hidden text reads the same numbers, so
  // Tab moves on to the next day instead of into a panel with nothing to
  // focus.
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          className,
          "hover:bg-accent/60 data-[state=open]:bg-accent focus-visible:ring-ring cursor-pointer transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-inset"
        )}
        style={style}
      >
        {content}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-labelledby={titleId}
        className="max-h-(--radix-popover-content-available-height) w-60 gap-0 overflow-y-auto p-1.5"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DayDetails date={date} metrics={metrics} titleId={titleId} />
      </PopoverContent>
    </Popover>
  );
});
