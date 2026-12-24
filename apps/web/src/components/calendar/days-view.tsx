"use client";

import { allDayRowHides, allDayRowLabel } from "@kompose/state/all-day-bars";
import {
  currentDateAtom,
  eventWindowsAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  dayMetricsByDayAtom,
  hasDayDataAtom,
  sleepsAtom,
} from "@kompose/state/atoms/day-data";
import type { ItemsByDay } from "@kompose/state/day-items";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { ChevronDown } from "lucide-react";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Temporal } from "temporal-polyfill";
import { cn } from "@/lib/utils";
import {
  CREATE_EVENT_REQUEST_TTL_MS,
  chooseDayCountAtom,
  createEventRequestedAtom,
  openDayFromWeekAtom,
  openedFromWeekAtom,
  scrollToNowRequestedAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";
import { AllDayRow, WAITS_FOR_EVENTS } from "./all-day-row";
import { PIXELS_PER_HOUR } from "./constants";
import { CreationPreview } from "./event-creation/creation-preview";
import { EventCreationPopover } from "./event-creation/event-creation-popover";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  EventCreationContext,
  useEventCreation,
  useEventCreationState,
} from "./event-creation/use-event-creation";
import { columnsForDay } from "./event-position";
import { SleepBand } from "./events/sleep-band";
import { keyboardCreateStart } from "./keyboard-create-start";
import { DayColumn } from "./time-grid/day-column";
import { DayHeader } from "./time-grid/day-header";
import { GridEditContext } from "./time-grid/grid-edit";
import { TimeGutter } from "./time-grid/time-gutter";
import { TimedBlocks } from "./time-grid/timed-blocks";
import { useDayItems } from "./use-day-items";

/** Default scroll position on mount (7am), to show mornings' sleep and workouts. */
const DEFAULT_SCROLL_HOUR = 7;
/** Pixels above the default hour line, to show its whole label. */
const DEFAULT_SCROLL_CLEARANCE = 12;
/** Whether the dates had the row of day data, for the next time it opens. */
const keptStatsRowAtom = atomWithStorage("day-stats-row", false, undefined, {
  getOnInit: true,
});
/** Whether the all-day row shows every item, until the person changes it. */
const isRowOpenAtom = atomWithStorage("all-day-row-open", false, undefined, {
  getOnInit: true,
});
/** The all-day row's key among the pinned days. */
const ALL_DAY_ROW = "all-day";
/**
 * Where the hours are scrolled to, and where their scroller started on the
 * page then. Kept for when Settings or another view closes.
 */
let lastScroll = {
  gridTop: 0,
  isUpright: false,
  top: DEFAULT_SCROLL_HOUR * PIXELS_PER_HOUR - DEFAULT_SCROLL_CLEARANCE,
};

/** In parts of a pixel: with `offsetTop`, the hours creep at 125% zoom. */
function topOnPage(grid: HTMLElement): number {
  return grid.getBoundingClientRect().top + window.scrollY;
}

function isPageUpright(): boolean {
  return window.matchMedia("(orientation: portrait)").matches;
}

function scrollHours(grid: HTMLElement, top: number) {
  grid.scrollTop = top;
  lastScroll = {
    gridTop: topOnPage(grid),
    isUpright: isPageUpright(),
    top: grid.scrollTop,
  };
}

/** A short name for the zone on `day`, such as "EST" or "GMT+1". */
function timeZoneLabel(timeZone: string, day: Temporal.PlainDate): string {
  const noon = day.toZonedDateTime({ plainTime: "12:00", timeZone });
  return (
    new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: "short" })
      .formatToParts(noon.epochMilliseconds)
      .find((part) => part.type === "timeZoneName")?.value ?? ""
  );
}

export function DaysView() {
  const eventCreation = useEventCreationState();
  return (
    <EventCreationContext.Provider value={eventCreation}>
      <DaysViewInner />
    </EventCreationContext.Provider>
  );
}

const DaysViewInner = memo(function DaysViewInnerComponent() {
  const days = useAtomValue(visibleDaysAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollToNowRequested, setScrollToNowRequested] = useAtom(
    scrollToNowRequestedAtom
  );
  const headerRef = useRef<HTMLDivElement>(null);
  const [gridWidth, setGridWidth] = useState(0);
  const [pins, setPins] = useState<
    {
      day: string;
      days: Temporal.PlainDate[];
      items: ItemsByDay;
      columns: number;
    }[]
  >([]);
  const visibleDays = pins[0]?.days ?? days;
  const columns = pins[0]?.columns ?? columnsForDay(gridWidth / days.length);

  // Event creation context for click-and-drag
  const { actions } = useEventCreation();

  // Scroll vertically to 7am on the first mount for a sensible default
  // view; coming back from another page or view keeps the earlier scroll. Hour
  // labels sit centered on their line, so stop a little above it to show
  // the whole "7 AM" label.
  useLayoutEffect(() => {
    const grid = scrollRef.current;
    if (grid) {
      scrollHours(grid, lastScroll.top);
    }
  }, []);

  useLayoutEffect(() => {
    const grid = scrollRef.current;
    if (!(grid && scrollToNowRequested)) {
      return;
    }
    const now = Temporal.Now.zonedDateTimeISO(timeZone);
    const position = (now.hour + now.minute / 60) * PIXELS_PER_HOUR;
    // Instant for both the toolbar and keyboard; keep time visible near the center.
    scrollHours(grid, position - grid.clientHeight / 2);
    setScrollToNowRequested(false);
  }, [scrollToNowRequested, setScrollToNowRequested, timeZone]);

  // Keyboard and command-bar path to a new event; slots are mouse-only.
  const [createEventRequested, setCreateEventRequested] = useAtom(
    createEventRequestedAtom
  );
  const setCurrentDate = useSetAtom(currentDateAtom);
  useLayoutEffect(() => {
    const grid = scrollRef.current;
    const firstDay = visibleDays[0];
    if (!(grid && createEventRequested !== null && firstDay)) {
      return;
    }
    // One left waiting (calendars never loaded) can't open an editor on
    // some later visit.
    if (Date.now() - createEventRequested > CREATE_EVENT_REQUEST_TTL_MS) {
      setCreateEventRequested(null);
      return;
    }
    const start = keyboardCreateStart({
      length: Temporal.Duration.from({
        minutes: DEFAULT_EVENT_DURATION_MINUTES,
      }),
      now: Temporal.Now.zonedDateTimeISO(timeZone),
      visibleDays,
    });
    const startDay = start.toPlainDate();
    if (!visibleDays.some((day) => day.equals(startDay))) {
      // Show that day first; the request stays and runs once it's visible.
      setCurrentDate(startDay);
      return;
    }
    const result = actions.createAt(start);
    if (result === "waiting") {
      // Opened from another page: the calendars are still loading. The
      // request stays and runs again once they have.
      return;
    }
    setCreateEventRequested(null);
    scrollHours(
      grid,
      (start.hour + start.minute / 60) * PIXELS_PER_HOUR - grid.clientHeight / 3
    );
  }, [
    actions,
    createEventRequested,
    setCreateEventRequested,
    setCurrentDate,
    timeZone,
    visibleDays,
  ]);

  useLayoutEffect(() => {
    const grid = scrollRef.current;
    const header = headerRef.current;
    if (!(grid && header)) {
      return;
    }
    const measure = () => {
      setGridWidth(header.offsetWidth);
      // The hours stay where they are on screen when the all-day row or the
      // toolbar above them grows or shrinks: an observer runs before the frame
      // is drawn. Not from `grid.scrollTop`, which a taller grid can have cut
      // already. A turned phone keeps its first hour: the open row is lower
      // there, and nothing stays where it was on screen.
      const isTurned = isPageUpright() !== lastScroll.isUpright;
      const moved = isTurned ? 0 : topOnPage(grid) - lastScroll.gridTop;
      if (isTurned || moved !== 0) {
        scrollHours(grid, lastScroll.top + moved);
      }
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const windows = useAtomValue(eventWindowsAtom);
  const { isLoading, items } = useDayItems(windows, visibleDays);
  // Only at first: later there are items in the all-day row already.
  const [isOpening, setIsOpening] = useState(true);
  if (isOpening && !isLoading) {
    setIsOpening(false);
  }
  // Another editor can open while this one waits for a save.
  function pinLayout(day: string, snapshot: ItemsByDay) {
    const layout = { day, days: visibleDays, items: snapshot, columns };
    setPins((current) => [...current, layout]);
    return () => setPins((current) => current.filter((pin) => pin !== layout));
  }
  const pinnedRow = pins.find((pin) => pin.day === ALL_DAY_ROW)?.items;
  const [isRowOpen, setIsRowOpen] = useAtom(isRowOpenAtom);
  const rowButtonRef = useRef<HTMLButtonElement>(null);
  const openRow = () => {
    setIsRowOpen(true);
    // The "+N more" that was pressed goes away, and with it the focus.
    rowButtonRef.current?.focus();
  };
  const firstDay = visibleDays[0];
  const zoneLabel = useMemo(
    () => (firstDay ? timeZoneLabel(timeZone, firstDay) : ""),
    [timeZone, firstDay]
  );
  // Kept while a plugin that records day data is linked, so the grid doesn't
  // move when paging to days without data.
  const [keptStatsRow, keepStatsRow] = useAtom(keptStatsRowAtom);
  const showStatsRow = useAtomValue(hasDayDataAtom) ?? keptStatsRow;
  useEffect(() => keepStatsRow(showStatsRow), [keepStatsRow, showStatsRow]);

  const sleeps = useAtomValue(sleepsAtom);

  // Each day column width as percentage of the parent container
  const dayColumnWidth = `${100 / visibleDays.length}%`;
  const isWeek = visibleDays.length === WEEK_DAYS;
  const openDayFromWeek = useSetAtom(openDayFromWeekAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const backToWeek =
    useAtomValue(openedFromWeekAtom) && visibleDays.length === 1
      ? () => chooseDayCount(WEEK_DAYS)
      : undefined;

  const rowLabel = (
    <span className="flex h-7 items-center text-right leading-3 whitespace-pre-line">
      {allDayRowLabel(visibleDays.map(String), pinnedRow ?? items)}
    </span>
  );

  return (
    <div className="flex h-full flex-col">
      {/* Header row */}
      <div className="bg-background sticky top-0 z-10 flex shrink-0 border-b">
        {/* Above the hour labels: the time zone, and a label for the
            all-day row. */}
        <div className="text-muted-foreground flex w-16 shrink-0 flex-col border-r text-[10px]">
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
          <div className="flex flex-1 flex-col border-t">
            {allDayRowHides(visibleDays.map(String), pinnedRow ?? items) ? (
              <button
                aria-expanded={isRowOpen}
                className={cn(
                  "hover:bg-muted hover:text-foreground flex flex-1 cursor-pointer flex-col items-end pr-2",
                  isOpening && WAITS_FOR_EVENTS
                )}
                onClick={() => setIsRowOpen(!isRowOpen)}
                ref={rowButtonRef}
                type="button"
              >
                {rowLabel}
                <ChevronDown
                  aria-hidden
                  className={cn("mt-1 size-3.5", isRowOpen && "rotate-180")}
                />
              </button>
            ) : (
              <div
                className={cn("self-end pr-2", isOpening && WAITS_FOR_EVENTS)}
              >
                {rowLabel}
              </div>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden" ref={headerRef}>
          <div className="flex">
            {visibleDays.map((day) => {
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
              days={visibleDays}
              isOpen={isRowOpen}
              isOpening={isOpening}
              items={items}
              onOpen={openRow}
              pinned={pinnedRow}
              timeZone={timeZone}
            />
          </GridEditContext>
        </div>
      </div>

      {/* Scrollable hours: their labels, then the day columns */}
      <div
        className="min-h-0 flex-1 scrollbar-none overflow-x-hidden overflow-y-auto [&::-webkit-scrollbar]:hidden"
        // A drag held near its top or bottom scrolls it (dnd/edge-scroll.ts).
        data-hours-scroller=""
        onScroll={({ currentTarget: grid }) => {
          // Not where a taller grid cut it before `measure` has run.
          if (topOnPage(grid) === lastScroll.gridTop) {
            lastScroll.top = grid.scrollTop;
          }
        }}
        ref={scrollRef}
      >
        <div className="flex w-full">
          <TimeGutter
            className="border-r"
            showsNow={visibleDays.some((day) => day.equals(today))}
          />
          <div className="flex min-w-0 flex-1">
            {visibleDays.map((day) => {
              const dayKey = day.toString();
              const pinned = pins.find((pin) => pin.day === dayKey)?.items;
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

      {/* Event creation popover - shows after click-and-drag */}
      <EventCreationPopover />
    </div>
  );
});

DaysView.displayName = "DaysView";
