"use client";

import type { AgendaRow } from "@kompose/state/agenda-rows";
import { AGENDA_PAGE_DAYS, agendaRows } from "@kompose/state/agenda-rows";
import {
  currentDateAtom,
  monthWindows,
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue, useStore } from "jotai";
import type { Ref, UIEvent } from "react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import {
  agendaListAtom,
  scrollToNowRequestedAtom,
} from "@/state/calendar-navigation";
import { DayItemRow } from "./day-item-row";
import { useDayItems } from "./use-day-items";

type HeadingRow = Extract<AgendaRow, { type: "day" | "gap" }>;
type ItemRow = Exclude<AgendaRow, HeadingRow>;

/** Each day's heading (or a folded run of empty days) with its items. */
function daySections(rows: AgendaRow[]) {
  const sections: { heading: HeadingRow; rows: ItemRow[] }[] = [];
  for (const row of rows) {
    if (row.type === "day" || row.type === "gap") {
      sections.push({ heading: row, rows: [] });
    } else {
      sections.at(-1)?.rows.push(row);
    }
  }
  return sections;
}

/**
 * The agenda, in place of the hours grid: the days from the selected date,
 * 30 at a time. Another date (the date picker, Today) starts a new list.
 */
export function AgendaView() {
  const start = useAtomValue(currentDateAtom);
  return <AgendaList key={start.toString()} start={start} />;
}

function AgendaList({ start }: { start: Temporal.PlainDate }) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const [later, setLater] = useState(AGENDA_PAGE_DAYS);

  const lastMonth = start
    .add({ days: later - 1 })
    .toPlainYearMonth()
    .toString();
  // The same list while the days stay in the same months, so the events
  // aren't read again for each 30 days.
  const windows = useMemo(
    () =>
      monthWindows(
        start,
        Temporal.PlainYearMonth.from(lastMonth).toPlainDate({ day: 1 }),
        timeZone
      ),
    [lastMonth, start, timeZone]
  );
  const { isLoading, items } = useDayItems(windows);
  const sections = useMemo(
    () => daySections(agendaRows({ earlier: 0, items, later, start, today })),
    [items, later, start, today]
  );

  const showMore = useCallback(
    () => setLater((days) => days + AGENDA_PAGE_DAYS),
    []
  );
  // Reaching the end loads 30 more days. Not on the first sight of it: a
  // month with little planned would keep loading, and the button stays
  // for a run of empty days.
  const loadAtEnd = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button) {
        return;
      }
      let isFirst = true;
      const observer = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting && !isFirst) {
          showMore();
        }
        isFirst = false;
      });
      observer.observe(button);
      return () => observer.disconnect();
    },
    [showMore]
  );

  // Where the list was put, while it stays at now.
  const openedAt = useRef<number | null>(0);
  // The toolbar names the month of the top row.
  const store = useStore();
  const topDayAtom = useAtomValue(agendaListAtom);
  const followTop = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const list = event.currentTarget;
      if (list.scrollTop !== openedAt.current) {
        list.style.overflowAnchor = "";
      }
      for (const section of list.querySelectorAll<HTMLElement>("[data-day]")) {
        if (section.offsetTop + section.offsetHeight > list.scrollTop) {
          const day = section.dataset.day;
          if (day && day !== store.get(topDayAtom).toString()) {
            store.set(topDayAtom, Temporal.PlainDate.from(day));
          }
          return;
        }
      }
    },
    [store, topDayAtom]
  );

  // A list from today opens at its top, or as far down as it takes to have now
  // three quarters down, but not past the end of today. It's put there again
  // each time items come in, until it's scrolled by hand. Today, pressed on
  // it, goes back there. The request is the hours grid's too, so it's consumed
  // here.
  const scrollRef = useRef<HTMLDivElement>(null);
  const nowRef = useRef<HTMLLIElement>(null);
  const [scrollToNowRequested, setScrollToNowRequested] = useAtom(
    scrollToNowRequestedAtom
  );
  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (
      !(list && (scrollToNowRequested || list.scrollTop === openedAt.current))
    ) {
      return;
    }
    const now = start.equals(today) ? nowRef.current : null;
    const day = now?.closest("section");
    let top = 0;
    if (now && day) {
      top = Math.min(
        now.offsetTop - list.clientHeight * 0.75,
        day.offsetTop + day.offsetHeight - list.clientHeight
      );
      // The day's heading cuts a row in half, to show that there's more above.
      const heading = day.querySelector("h2")?.offsetHeight ?? 0;
      const least = now.offsetTop + now.offsetHeight - list.clientHeight;
      const row = [...day.querySelectorAll("li")].find(
        ({ offsetHeight, offsetTop }) =>
          offsetTop + offsetHeight - heading > top &&
          offsetTop + offsetHeight / 2 - heading >= least
      );
      if (top > 0 && row) {
        top = row.offsetTop + row.offsetHeight / 2 - heading;
      }
    }
    list.scrollTo({ top });
    openedAt.current = isLoading ? list.scrollTop : null;
    // The browser moves a list to keep its top rows still as others come in
    // above, which would look like a scroll by hand.
    list.style.overflowAnchor = isLoading ? "none" : "";
    setScrollToNowRequested(false);
  });

  return (
    <div
      className="bg-background relative h-full overflow-y-auto"
      onScroll={followTop}
      ref={scrollRef}
    >
      <div className="relative mx-auto max-w-3xl px-2 pb-6">
        {/* Beside the first heading, so rows don't move up when it goes. */}
        {isLoading && later === AGENDA_PAGE_DAYS ? (
          <p
            className="text-muted-foreground absolute top-4 right-5 z-20 text-xs"
            role="status"
          >
            Loading events…
          </p>
        ) : null}
        {sections.map(({ heading, rows }) => (
          <section data-day={heading.day.toString()} key={heading.key}>
            <DayHeading heading={heading} today={today} />
            {rows.length > 0 ? (
              <ul className="py-1">
                {heading.day.equals(today) ? (
                  <TodayRows nowRef={nowRef} rows={rows} timeZone={timeZone} />
                ) : (
                  rows.map((row) => rowLine(row, timeZone))
                )}
              </ul>
            ) : null}
          </section>
        ))}
        <div className="px-3 pt-4">
          <Button onClick={showMore} ref={loadAtEnd} variant="outline">
            Show {AGENDA_PAGE_DAYS} more days
          </Button>
        </div>
      </div>
    </div>
  );
}

const rowLine = (row: ItemRow, timeZone: string) => (
  <li key={row.key}>
    <DayItemRow row={row} timeZone={timeZone} />
  </li>
);

/** Today's items, with the time now between those that have begun and the rest. */
function TodayRows({
  nowRef,
  rows,
  timeZone,
}: {
  nowRef: Ref<HTMLLIElement>;
  rows: ItemRow[];
  timeZone: string;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const next = rows.findIndex(
    ({ item }) =>
      "segmentStart" in item &&
      Temporal.ZonedDateTime.compare(item.segmentStart, now) > 0
  );
  // One list with the line in it, so that an item keeps its row, and the
  // editor open on it, when it begins.
  const lines = rows.map((row) => rowLine(row, timeZone));
  lines.splice(
    next === -1 ? rows.length : next,
    0,
    <li className="flex items-center gap-2 px-3" key="now" ref={nowRef}>
      <span className="bg-now text-now-foreground rounded-full px-1.5 text-[11px] leading-4 font-medium tabular-nums">
        {formatTime(now)}
      </span>
      <span aria-hidden className="bg-now h-0.5 flex-1" />
    </li>
  );
  return lines;
}

const shortDate = (day: Temporal.PlainDate, today: Temporal.PlainDate) =>
  day.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: day.year === today.year ? undefined : "numeric",
  });

/**
 * Stays at the top while its items scroll under it. Today, Tomorrow and
 * Yesterday carry their dates; a run of empty days names its first and
 * last.
 */
function DayHeading({
  heading,
  today,
}: {
  heading: HeadingRow;
  today: Temporal.PlainDate;
}) {
  const { day } = heading;
  const last = heading.type === "gap" ? heading.last : day;
  const isRun = !last.equals(day);
  const daysAway = today.until(day).days;
  const isEmpty = heading.type === "gap" || heading.isEmpty;
  return (
    <h2
      className={cn(
        "bg-background text-muted-foreground sticky top-0 z-10 flex items-baseline gap-2 px-3 pt-4 pb-1.5 text-sm font-medium",
        !isEmpty && "border-b",
        daysAway === 0 && "text-foreground"
      )}
    >
      {isRun
        ? `${shortDate(day, today)} – ${shortDate(last, today)}`
        : formatDayLabel(day, today)}
      {!isRun && Math.abs(daysAway) <= 1 ? (
        <span className="text-muted-foreground text-xs font-normal">
          {day.toLocaleString(undefined, {
            day: "numeric",
            month: "short",
            weekday: "short",
          })}
        </span>
      ) : null}
      {isEmpty ? (
        <span className="text-muted-foreground ml-auto text-xs font-normal">
          Nothing planned
        </span>
      ) : null}
    </h2>
  );
}
