"use client";

import { allDayRowLabel } from "@kompose/state/all-day-bars";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  dayMetricsByDayAtom,
  hasDayDataAtom,
  sleepsAtom,
} from "@kompose/state/atoms/day-data";
import type { ItemsByDay } from "@kompose/state/day-items";
import { useAtomValue, useSetAtom } from "jotai";
import type { Ref, UIEvent } from "react";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import { cn } from "@/lib/utils";
import {
  chooseDayCountAtom,
  openDayFromWeekAtom,
  openedFromWeekAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";
import { AllDayRow } from "./all-day-row";
import { CreationPreview } from "./event-creation/creation-preview";
import { useEventCreation } from "./event-creation/use-event-creation";
import { SleepBand } from "./events/sleep-band";
import { DayColumn } from "./time-grid/day-column";
import { DayHeader } from "./time-grid/day-header";
import { GridEditContext } from "./time-grid/grid-edit";
import { TimeGutter } from "./time-grid/time-gutter";
import { TimedBlocks } from "./time-grid/timed-blocks";

/** The all-day row's key among the pinned days. */
const ALL_DAY_ROW = "all-day";

/** A short name for the zone on `day`, such as "EST" or "GMT+1". */
function timeZoneLabel(timeZone: string, day: Temporal.PlainDate): string {
  const noon = day.toZonedDateTime({ plainTime: "12:00", timeZone });
  return (
    new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: "short" })
      .formatToParts(noon.epochMilliseconds)
      .find((part) => part.type === "timeZoneName")?.value ?? ""
  );
}

/** Days side by side: their dates and all-day row, over hours that scroll. */
export function DaysPage({
  columns,
  days,
  headerRef,
  hoursClassName,
  hoursRef,
  inView,
  items,
  left,
  onHoursScroll,
  pinnedItems,
  pinLayout,
}: {
  columns: number;
  days: Temporal.PlainDate[];
  headerRef?: Ref<HTMLDivElement>;
  hoursClassName?: string;
  hoursRef?: Ref<HTMLDivElement>;
  /** On a phone, days wait to either side of those in view. */
  inView: boolean;
  items: ItemsByDay;
  /** The page's place in the phone's strip. */
  left: string;
  onHoursScroll: (event: UIEvent<HTMLDivElement>) => void;
  /** A day's items, or the all-day row's, as they were when an editor opened. */
  pinnedItems: (day: string) => ItemsByDay | undefined;
  pinLayout: (day: string, items: ItemsByDay) => () => void;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { actions } = useEventCreation();
  const pinnedRow = pinnedItems(ALL_DAY_ROW);
  const firstDay = days[0];
  const zoneLabel = useMemo(
    () => (firstDay ? timeZoneLabel(timeZone, firstDay) : ""),
    [timeZone, firstDay]
  );
  // Kept while a plugin that records day data is linked, so the grid doesn't
  // move when paging to days without data.
  const showStatsRow = useAtomValue(hasDayDataAtom);

  const sleeps = useAtomValue(sleepsAtom);

  // Each day column width as percentage of the parent container
  const dayColumnWidth = `${100 / days.length}%`;
  const isWeek = days.length === WEEK_DAYS;
  const openDayFromWeek = useSetAtom(openDayFromWeekAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const backToWeek =
    useAtomValue(openedFromWeekAtom) && days.length === 1
      ? () => chooseDayCount(WEEK_DAYS)
      : undefined;

  return (
    <div
      className="phone:@container phone:isolate phone:absolute phone:inset-y-0 phone:w-full phone:overflow-clip phone:[view-timeline:--days-page_inline] flex h-full flex-col"
      inert={!inView}
      style={{ left }}
    >
      {/* Header row */}
      <div className="sticky top-0 z-10 flex shrink-0">
        {/* Above the hour labels: the time zone, and a label for the
            all-day row. */}
        <div className="hour-labels bg-background text-muted-foreground phone:w-12 flex w-16 shrink-0 flex-col border-r border-b text-[10px]">
          <span
            className={cn(
              "flex shrink-0 items-center justify-end pr-2",
              showStatsRow ? "h-[3.75rem]" : "h-12"
            )}
            title={timeZone}
          >
            {zoneLabel}
          </span>
          {/* The all-day row always shows, so paging doesn't move the grid. */}
          <span className="flex h-7 items-center justify-end border-t pr-2 text-right leading-3 whitespace-pre-line">
            {allDayRowLabel(days.map(String), pinnedRow ?? items)}
          </span>
        </div>
        <div
          className="days-edge bg-background phone:isolate min-w-0 flex-1 overflow-hidden border-b"
          ref={headerRef}
        >
          <div className="flex">
            {days.map((day) => {
              const dayKey = day.toString();
              return (
                <DayHeader
                  date={day}
                  key={dayKey}
                  metrics={metricsByDay.get(dayKey)}
                  onBackToWeek={backToWeek}
                  onOpenDay={isWeek ? openDayFromWeek : undefined}
                  showStatsRow={showStatsRow}
                  width={dayColumnWidth}
                />
              );
            })}
          </div>

          <GridEditContext
            value={() => pinLayout(ALL_DAY_ROW, pinnedRow ?? items)}
          >
            <AllDayRow
              days={days}
              items={items}
              pinned={pinnedRow}
              timeZone={timeZone}
            />
          </GridEditContext>
        </div>
      </div>

      {/* Scrollable hours: their labels, then the day columns */}
      <div
        className={cn(
          "min-h-0 flex-1 scrollbar-none overflow-x-hidden overflow-y-auto [&::-webkit-scrollbar]:hidden",
          inView &&
            "phone:transition-[margin] phone:duration-200 phone:ease-out",
          hoursClassName
        )}
        // A drag held near its top or bottom scrolls it (dnd/edge-scroll.ts).
        data-hours-scroller=""
        onScroll={inView ? onHoursScroll : undefined}
        ref={hoursRef}
      >
        {/* A drag over the hour labels keeps its cursor. */}
        <div className="flex w-full has-[.cursor-grabbing]:cursor-grabbing">
          <TimeGutter
            className="hour-labels border-r"
            showsNow={days.some((day) => day.equals(today))}
          />
          <div className="days-edge phone:isolate flex min-w-0 flex-1">
            {days.map((day) => {
              const dayKey = day.toString();
              const pinned = pinnedItems(dayKey);
              return (
                <DayColumn
                  date={day}
                  key={dayKey}
                  onSlotDragMove={actions.onSlotDragMove}
                  onSlotHover={actions.onSlotHover}
                  onSlotLeave={actions.onSlotLeave}
                  onSlotMouseDown={actions.onSlotMouseDown}
                  onSlotMouseUp={actions.onSlotMouseUp}
                  overlay={<CreationPreview columnDate={day} />}
                  timeZone={timeZone}
                  width={dayColumnWidth}
                >
                  {sleeps.map((sleep) => (
                    <SleepBand
                      asleepMinutes={sleep.details.asleepMinutes}
                      columnDate={day}
                      end={sleep.endAt}
                      isNap={sleep.details.nap}
                      key={sleep.id}
                      start={sleep.startAt}
                      timeZone={timeZone}
                    />
                  ))}
                  <GridEditContext
                    value={() => pinLayout(dayKey, pinned ?? items)}
                  >
                    <TimedBlocks
                      day={dayKey}
                      items={items}
                      maxColumns={columns}
                      pinned={pinned}
                    />
                  </GridEditContext>
                </DayColumn>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
