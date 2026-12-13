"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { DayMetrics } from "@kompose/state/atoms/day-data";
import {
  describeDayMetrics,
  shortCalories,
} from "@kompose/state/atoms/day-data";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ChevronLeft,
  CircleCheck,
  Flame,
  Moon,
  Utensils,
} from "lucide-react";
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
  /** How many tasks the day's Done holds. */
  doneCount: number;
  /** The day's numbers from the user's plugins, such as its recovery score. */
  metrics?: DayMetrics;
  /** On a day opened from the week: "‹ Week" goes back to it. */
  onBackToWeek?: () => void;
  /** In the week: the date opens that day. */
  onOpenDay?: (date: Temporal.PlainDate) => void;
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
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex items-center gap-1", className)}>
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
    <HeaderItem className="@max-[150px]/day:gap-px">
      <Icon className="size-3 @max-[150px]/day:size-2.5" />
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
 * How many tasks the day's Done holds, if any. With `readOut` false, the
 * header's popover label already reads it out.
 */
function DoneCount({ count, readOut }: { count: number; readOut: boolean }) {
  if (count === 0) {
    return null;
  }
  return (
    <>
      <HeaderItem className="@max-[150px]/day:gap-px">
        <CircleCheck className="size-3 @max-[150px]/day:size-2.5" />
        {count}
      </HeaderItem>
      {readOut ? <span className="sr-only">{count} done</span> : null}
    </>
  );
}

/**
 * A row of header numbers. An item that doesn't fit the column wraps out of
 * sight, the last one first.
 */
const ITEM_ROW =
  "text-muted-foreground flex h-4 min-w-0 flex-wrap items-center gap-x-2.5 overflow-hidden text-[11px] tabular-nums";

export const DayHeader = memo(function DayHeaderInner({
  date,
  doneCount,
  metrics,
  onBackToWeek,
  onOpenDay,
  showStatsRow,
  width,
}: DayHeaderProps) {
  const isTodayHighlight = useAtomValue(todayPlainDateAtom).equals(date);
  const titleId = useId();
  const description = [
    ...(metrics ? describeDayMetrics(metrics) : []),
    ...(doneCount > 0 ? [`${doneCount} done`] : []),
  ].join(", ");
  const burned = metrics?.energy_burned_kcal;
  const eaten = metrics?.energy_eaten_kcal;
  const dayName = date.toLocaleString(undefined, {
    day: "numeric",
    month: "long",
    weekday: "long",
  });

  const dateParts = (
    <>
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
    </>
  );

  return (
    <div
      className={cn(
        "border-border @container/day relative flex shrink-0 flex-col justify-center gap-0.5 border-r px-2.5 text-left last:border-r-0",
        showStatsRow ? "h-[3.75rem]" : "h-12",
        isTodayHighlight ? "bg-foreground/[0.03]" : ""
      )}
      style={{ scrollSnapAlign: "start", width }}
    >
      {metrics ? (
        // A click anywhere but the date opens every number of the day; the
        // header has room for a few. It lies under the header's text, whose
        // clicks pass through to it. Focus stays on it, and its label reads
        // the same numbers, so Tab moves on to the next day instead of into
        // a panel with nothing to focus.
        <Popover>
          <PopoverTrigger
            aria-label={`${dayName}: ${description}`}
            className="hover:bg-accent/60 data-[state=open]:bg-accent focus-visible:ring-ring absolute inset-0 cursor-pointer transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-inset"
          />
          <PopoverContent
            align="start"
            aria-labelledby={titleId}
            className="max-h-(--radix-popover-content-available-height) w-60 gap-0 overflow-y-auto p-1.5"
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <DayDetails date={date} metrics={metrics} titleId={titleId} />
          </PopoverContent>
        </Popover>
      ) : null}

      <span className="pointer-events-none relative flex h-6 items-center gap-1.5">
        {onBackToWeek ? (
          <button
            className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring pointer-events-auto -ml-1.5 flex h-6 items-center rounded-md pr-1.5 text-sm outline-none focus-visible:ring-2"
            onClick={onBackToWeek}
            type="button"
          >
            <ChevronLeft aria-hidden className="size-4" />
            Week
          </button>
        ) : null}
        {onOpenDay ? (
          <button
            aria-label={`Open ${dayName}`}
            className="hover:bg-accent focus-visible:ring-ring pointer-events-auto -mx-1 flex h-6 items-center gap-1.5 rounded-md px-1 outline-none focus-visible:ring-2"
            onClick={() => onOpenDay(date)}
            type="button"
          >
            {dateParts}
          </button>
        ) : (
          <span aria-hidden={metrics ? true : undefined} className="contents">
            {dateParts}
          </span>
        )}
        {/* Tasks done, then calories burned and eaten. A narrow day column
            draws them tighter, so both calories fit beside today's date,
            which is wider in bold. The count comes first: it wraps out of
            sight last. */}
        <span
          className={cn(
            ITEM_ROW,
            "ml-1 flex-1 @max-[150px]/day:ml-0 @max-[150px]/day:gap-x-1"
          )}
        >
          <DoneCount count={doneCount} readOut={!metrics} />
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

      {showStatsRow ? (
        // Recovery, strain and the sleep score.
        <span className={cn(ITEM_ROW, "pointer-events-none relative")}>
          {metrics?.recovery_score === undefined ? null : (
            <HeaderItem>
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
            <HeaderItem>
              <Activity className="size-3" />
              {metrics.strain.toFixed(1)}
            </HeaderItem>
          )}
          {metrics?.sleep_performance === undefined ? null : (
            <HeaderItem>
              <Moon className="size-3" />
              {Math.round(metrics.sleep_performance)}%
            </HeaderItem>
          )}
        </span>
      ) : null}
    </div>
  );
});
