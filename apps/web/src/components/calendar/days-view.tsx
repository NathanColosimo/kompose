"use client";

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
import { isPhoneAtom } from "@/state/sidebar";
import { AllDayRow } from "./all-day-row";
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
/** Pixels above the default hour line, enough to show its whole label. */
const HOUR_LABEL_CLEARANCE = 12;
/** Where the grid was scrolled when it unmounted, for Settings or another view. */
let lastScrollTop: number | null = null;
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
  const headerContainerRef = useRef<HTMLDivElement>(null);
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
  const [headerHeight, setHeaderHeight] = useState(49);

  // Event creation context for click-and-drag
  const { actions, state } = useEventCreation();
  // On a phone, room to scroll a late slot clear of its sheet: there at once
  // (reduced motion gives everything else a brief transition), and shrinking as
  // the sheet leaves, so the hours glide back.
  const roomForSheet = cn(
    "phone:after:block",
    state.popover
      ? "phone:after:h-dvh phone:after:transition-none"
      : "phone:after:h-0 phone:after:transition-[height] phone:after:duration-200"
  );

  // Scroll vertically to 7am on the first mount for a sensible default
  // view; coming back from another page or view keeps the earlier scroll. Hour
  // labels sit centered on their line, so stop a little above it to show
  // the whole "7 AM" label.
  useLayoutEffect(() => {
    const grid = scrollRef.current;
    if (!grid) {
      return;
    }
    grid.scrollTop =
      lastScrollTop ??
      DEFAULT_SCROLL_HOUR * PIXELS_PER_HOUR - HOUR_LABEL_CLEARANCE;
    return () => {
      lastScrollTop = grid.scrollTop;
    };
  }, []);

  useLayoutEffect(() => {
    const grid = scrollRef.current;
    if (!(grid && scrollToNowRequested)) {
      return;
    }
    const now = Temporal.Now.zonedDateTimeISO(timeZone);
    const position = (now.hour + now.minute / 60) * PIXELS_PER_HOUR;
    // Instant for both the toolbar and keyboard; keep time visible near the center.
    grid.scrollTop = Math.max(0, position - grid.clientHeight / 2);
    setScrollToNowRequested(false);
  }, [scrollToNowRequested, setScrollToNowRequested, timeZone]);

  // Keyboard and command-bar path to a new event; slots are mouse-only.
  const isPhone = useAtomValue(isPhoneAtom);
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
    // On a phone the sheet scrolls to its slot.
    if (!isPhone) {
      grid.scrollTop = Math.max(
        0,
        (start.hour + start.minute / 60) * PIXELS_PER_HOUR -
          grid.clientHeight / 3
      );
    }
  }, [
    actions,
    createEventRequested,
    isPhone,
    setCreateEventRequested,
    setCurrentDate,
    timeZone,
    visibleDays,
  ]);

  // Track header height (dates + all-day row) to align the gutter corner
  useLayoutEffect(() => {
    const node = headerContainerRef.current;
    if (!node) {
      return;
    }

    const measure = () => {
      setHeaderHeight(node.offsetHeight || 49);
      setGridWidth(scrollRef.current?.clientWidth ?? node.offsetWidth);
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const windows = useAtomValue(eventWindowsAtom);
  const { items } = useDayItems(windows, visibleDays);
  // Another editor can open while this one waits for a save.
  function pinLayout(day: string, snapshot: ItemsByDay) {
    const layout = { day, days: visibleDays, items: snapshot, columns };
    setPins((current) => [...current, layout]);
    return () => setPins((current) => current.filter((pin) => pin !== layout));
  }
  const firstDay = visibleDays[0];
  const zoneLabel = useMemo(
    () => (firstDay ? timeZoneLabel(timeZone, firstDay) : ""),
    [timeZone, firstDay]
  );
  // Kept while a plugin that records day data is linked, so the grid doesn't
  // move when paging to days without data.
  const showStatsRow = useAtomValue(hasDayDataAtom);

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

  return (
    <div className="flex h-full">
      {/* Fixed time gutter column */}
      <div className="bg-background phone:w-12 flex w-16 shrink-0 flex-col border-r">
        {/* Corner above the gutter: the time zone, and a label for the
            all-day row. Its height matches the header block. */}
        <div
          className="text-muted-foreground flex shrink-0 flex-col border-b text-[0.625rem]"
          style={{ height: headerHeight }}
        >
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
          <span className="flex flex-1 items-start justify-end border-t pt-1.5 pr-2">
            All day
          </span>
        </div>
        {/* Time gutter - scrolls vertically with the body */}
        <div className="min-h-0 flex-1 overflow-hidden">
          <TimeGutterSynced
            className={roomForSheet}
            scrollRef={scrollRef}
            showsNow={visibleDays.some((day) => day.equals(today))}
          />
        </div>
      </div>

      {/* Main area with vertical scrolling only */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header row */}
        <div
          className="bg-background sticky top-0 z-10 shrink-0 overflow-hidden border-b"
          ref={(node) => {
            headerContainerRef.current = node;
          }}
        >
          <div className="flex flex-col" style={{ width: "100%" }}>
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

            <AllDayRow
              byDay={items.allDay}
              days={visibleDays}
              timeZone={timeZone}
            />
          </div>
        </div>

        {/* Scrollable day columns - vertical only */}
        <div
          className={cn(
            "min-h-0 flex-1 scrollbar-none overflow-x-hidden overflow-y-auto [&::-webkit-scrollbar]:hidden",
            roomForSheet
          )}
          // A drag held near its top or bottom scrolls it (dnd/edge-scroll.ts).
          data-hours-scroller=""
          ref={scrollRef}
        >
          <div className="flex w-full">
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

        {/* Event creation popover - shows after click-and-drag */}
        <EventCreationPopover />
      </div>
    </div>
  );
});

/**
 * TimeGutterSynced - Time gutter that syncs its vertical scroll with the main scroll area.
 */
function TimeGutterSynced({
  className,
  scrollRef,
  showsNow,
}: {
  className: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  showsNow: boolean;
}) {
  const gutterRef = useRef<HTMLDivElement>(null);

  // Sync vertical scroll position with main scroll area
  useEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) {
      return;
    }

    const handleScroll = () => {
      if (gutterRef.current) {
        gutterRef.current.scrollTop = scrollContainer.scrollTop;
      }
    };

    handleScroll();
    scrollContainer.addEventListener("scroll", handleScroll, { passive: true });
    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [scrollRef]);

  return (
    <div className={cn("h-full overflow-hidden", className)} ref={gutterRef}>
      <TimeGutter showsNow={showsNow} />
    </div>
  );
}

DaysView.displayName = "DaysView";
