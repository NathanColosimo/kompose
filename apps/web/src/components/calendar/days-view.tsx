"use client";

import {
  currentDateAtom,
  eventWindowsAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import type { ItemsByDay } from "@kompose/state/day-items";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  memo,
  useDeferredValue,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Temporal } from "temporal-polyfill";
import { useShowsTaskList } from "@/hooks/use-shows-task-list";
import { cn } from "@/lib/utils";
import {
  CREATE_EVENT_REQUEST_TTL_MS,
  createEventRequestedAtom,
  scrollToNowRequestedAtom,
  visibleDaysAtom,
} from "@/state/calendar-navigation";
import { isPhoneAtom } from "@/state/sidebar";
import { PIXELS_PER_HOUR } from "./constants";
import { DaysPage } from "./days-page";
import { EventCreationPopover } from "./event-creation/event-creation-popover";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  EventCreationContext,
  useEventCreation,
  useEventCreationState,
} from "./event-creation/use-event-creation";
import { columnsForDay } from "./event-position";
import { keyboardCreateStart } from "./keyboard-create-start";
import { StripPlaces } from "./strip-places";
import { useDayItems } from "./use-day-items";
import { useDayPager } from "./use-day-pager";

/** Default scroll position on mount (7am), to show mornings' sleep and workouts. */
const DEFAULT_SCROLL_HOUR = 7;
/**
 * Pixels above the default hour line: 12 to show its whole label, and 56
 * that the all-day row covers once it has loaded its two lanes and "+N more".
 */
const DEFAULT_SCROLL_CLEARANCE = 12 + 56;
/**
 * Where the hours are scrolled to, and where their scroller started on the
 * page then. Kept for when Settings or another view closes.
 */
let lastScroll = {
  gridTop: 0,
  top: DEFAULT_SCROLL_HOUR * PIXELS_PER_HOUR - DEFAULT_SCROLL_CLEARANCE,
};

/** In parts of a pixel: with `offsetTop`, the hours creep at 125% zoom. */
function topOnPage(grid: HTMLElement): number {
  return grid.getBoundingClientRect().top + window.scrollY;
}

function scrollHours(grid: HTMLElement, top: number) {
  grid.scrollTop = top;
  lastScroll = { gridTop: topOnPage(grid), top: grid.scrollTop };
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
  const { isAtRest, onSwipe, pages, restSlot, slot, stripRef } =
    useDayPager(visibleDays);
  const columns = pins[0]?.columns ?? columnsForDay(gridWidth / days.length);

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
      scrollHours(
        grid,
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

  /**
   * Brings the days waiting to either side level with the hours in view. With
   * midnight in sight and fewer all-day items, theirs can't scroll up that far.
   * They start lower instead, and close the gap once they are in view.
   */
  function alignPages() {
    const strip = stripRef.current;
    const hours = scrollRef.current;
    if (!(strip && hours && pages.length > 1)) {
      // A window that got wide in mid-swipe draws only the page it went to.
      hours?.style.removeProperty("margin-top");
      return;
    }
    const { left, width } = strip.getBoundingClientRect();
    let { top } = hours.getBoundingClientRect();
    if (isAtRest) {
      hours.style.marginTop = "";
      top = hours.previousElementSibling?.getBoundingClientRect().bottom ?? top;
    }
    for (const other of strip.querySelectorAll<HTMLElement>(
      "[data-hours-scroller]"
    )) {
      const header = other.previousElementSibling?.getBoundingClientRect();
      // In mid-swipe the days just left are still in sight, and would jump.
      if (
        header &&
        other !== hours &&
        (isAtRest || Math.abs(header.left - left) >= width)
      ) {
        const midnight = top - hours.scrollTop - header.bottom;
        other.style.marginTop = `${Math.max(midnight, 0)}px`;
        other.scrollTop = -midnight;
      }
    }
  }
  // An all-day row that gets lower with midnight at the top scrolls nothing.
  const alignAgain = useEffectEvent(() => alignPages());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a swipe hands both refs to the next page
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
      // already. Days drawn only as a quick swipe reaches them start at midnight.
      const moved = topOnPage(grid) - lastScroll.gridTop;
      if (moved !== 0 || grid.scrollTop === 0) {
        scrollHours(grid, lastScroll.top + moved);
      }
      alignAgain();
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [slot]);

  const windows = useAtomValue(eventWindowsAtom);
  const { items } = useDayItems(
    windows,
    pages.flatMap((page) => page.days)
  );
  // The days waiting to either side follow, so those in view aren't held up,
  // and so do all of them while a phone's task list covers them.
  const itemsAround = useDeferredValue(isPhone ? items : null) ?? items;
  const isCovered = useShowsTaskList();
  // Another editor can open while this one waits for a save.
  function pinLayout(day: string, snapshot: ItemsByDay) {
    const layout = { day, days: visibleDays, items: snapshot, columns };
    setPins((current) => [...current, layout]);
    return () => setPins((current) => current.filter((pin) => pin !== layout));
  }

  useLayoutEffect(alignPages);

  return (
    <>
      {/* On a phone a sideways swipe goes to the next days. Safari
          would select their text under a held finger; a mouse still can. */}
      <div
        className="days-strip phone:relative phone:snap-x phone:snap-mandatory phone:overflow-x-auto phone:overflow-y-hidden phone:overscroll-x-contain phone:scrollbar-none h-full pointer-coarse:select-none"
        onScroll={onSwipe}
        ref={stripRef}
      >
        {isPhone ? <StripPlaces restSlot={restSlot} /> : null}
        {pages.map((page) => {
          if (!page.isDrawn) {
            return null;
          }
          const inView = page.slot === slot;
          return (
            <DaysPage
              columns={columns}
              days={page.days}
              headerRef={inView ? headerRef : undefined}
              hoursClassName={inView ? roomForSheet : undefined}
              hoursRef={inView ? scrollRef : undefined}
              inView={inView}
              items={inView && !isCovered ? items : itemsAround}
              key={page.slot}
              left={`calc(${page.slot} * var(--page-step, 100%))`}
              onHoursScroll={({ currentTarget: grid }) => {
                // Not where a taller grid cut it before `measure` has run.
                if (topOnPage(grid) === lastScroll.gridTop) {
                  lastScroll.top = grid.scrollTop;
                }
                alignPages();
              }}
              pinLayout={pinLayout}
              pinnedItems={(day) =>
                inView ? pins.find((pin) => pin.day === day)?.items : undefined
              }
            />
          );
        })}
      </div>

      {/* Event creation popover - shows after click-and-drag */}
      <EventCreationPopover />
    </>
  );
});

DaysView.displayName = "DaysView";
