"use client";

import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { itemKey } from "@kompose/state/agenda-rows";
import {
  currentDateAtom,
  monthWindows,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type {
  DayItem,
  GoogleEventSource,
  ItemsByDay,
} from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import type { WeekBar } from "@kompose/state/month-grid";
import {
  MONTH_WEEKS,
  monthDate,
  monthGridWeeks,
  nextPlannedDays,
  weekBars,
} from "@kompose/state/month-grid";
import { formatDayLabel, weekOf } from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronRight, X } from "lucide-react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { tagInk } from "@/components/tags/tag-glyph";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openDayFromMonthAtom } from "@/state/calendar-navigation";
import { isPhoneAtom } from "@/state/sidebar";
import { DayItemRow } from "./day-item-row";
import { eventColor } from "./events/block-content";
import { taskMarkSwatch } from "./events/task-event";
import { useDayItems } from "./use-day-items";
import { PAGE_CLASS, STRIP_CLASS, usePager } from "./use-pager";

/** The day number's row, above the bars. */
const NUMBER_ROW_PX = 26;
const BAR_PX = 18;
const BAR_GAP_PX = 2;
/** The days after an empty one its list shows. */
const NEXT_DAYS = 3;

/** Arrow keys move the selected day by a day or a week. */
const DAY_STEPS: Record<string, number> = {
  ArrowDown: 7,
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
};

function daysWide(days: number) {
  return `${(days * 100) / 7}%`;
}

const longDay = (day: Temporal.PlainDate) =>
  day.toLocaleString(undefined, {
    day: "numeric",
    month: "long",
    weekday: "long",
  });

/**
 * The selected date's month, in place of the hours grid: six weeks from
 * Sunday, each day's items as bars with "+N" for the rest. A click (or
 * Enter) on a day lists its items under the grid; on the day listed, it
 * opens that day. Arrow keys move the day, Escape closes the list. A phone's
 * days are too narrow to read a bar in: they have dots, and the list is always
 * open.
 */
export function MonthView() {
  const [selected, setSelected] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const openDay = useSetAtom(openDayFromMonthAtom);
  const isPhone = useAtomValue(isPhoneAtom);
  const [isListWanted, setListWanted] = useState(false);
  const isListOpen = isPhone || isListWanted;

  const monthKey = selected.toPlainYearMonth().toString();
  const { onSwipe, pages, slot, stripRef } = usePager((offset) =>
    Temporal.PlainYearMonth.from(monthKey).add({ months: offset }).toString()
  );
  const months = useMemo(
    () =>
      pages.map(({ isDrawn, offset, slot: pageSlot }) => {
        const month = Temporal.PlainYearMonth.from(monthKey).add({
          months: offset,
        });
        return { isDrawn, month, pageSlot, weeks: monthGridWeeks(month) };
      }),
    [monthKey, pages]
  );
  // Loaded with everything the months one swipe away show, also while they
  // aren't drawn: the list under the grid tells how far it knows.
  const { lastDay, windows } = useMemo(() => {
    const gridStart = (offset: number) =>
      weekOf(
        Temporal.PlainYearMonth.from(monthKey)
          .add({ months: offset })
          .toPlainDate({ day: 1 })
      );
    const swipes = isPhone ? 1 : 0;
    const last = gridStart(swipes).add({ days: MONTH_WEEKS * 7 - 1 });
    return {
      lastDay: last,
      windows: monthWindows(gridStart(-swipes), last, timeZone),
    };
  }, [isPhone, monthKey, timeZone]);
  const { items } = useDayItems(windows);

  // How many bars a day has room for, from the weeks' drawn height.
  const [weekHeight, setWeekHeight] = useState<number | null>(null);
  const measureWeeks = useCallback((weeksElement: HTMLElement | null) => {
    if (!weeksElement) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setWeekHeight(entry.contentRect.height / MONTH_WEEKS);
      }
    });
    observer.observe(weeksElement);
    return () => observer.disconnect();
  }, []);
  const lines =
    isPhone || weekHeight === null
      ? 0
      : Math.floor((weekHeight - NUMBER_ROW_PX) / (BAR_PX + BAR_GAP_PX));

  // The selected day's button, for the arrow keys (once it is drawn, as it
  // may be in another month) and for Escape to come back to.
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  const focusOnDraw = useRef(false);
  const trackSelected = useCallback((button: HTMLButtonElement | null) => {
    selectedButton.current = button;
    if (button && focusOnDraw.current) {
      focusOnDraw.current = false;
      button.focus();
    }
  }, []);

  const pick = (day: Temporal.PlainDate) => {
    if (isListOpen && day.equals(selected)) {
      openDay(day);
      return;
    }
    setSelected(day);
    setListWanted(true);
  };

  // The calendar's own arrow keys (calendar-hotkeys.tsx) skip a key
  // handled here.
  const moveSelection = (event: KeyboardEvent) => {
    const step = DAY_STEPS[event.key];
    if (
      step === undefined ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    focusOnDraw.current = true;
    setSelected(selected.add({ days: step }));
  };

  // An editor in the list handles its own Escape first.
  const closeList = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || !isListOpen) {
      return;
    }
    event.preventDefault();
    setListWanted(false);
    selectedButton.current?.focus();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from anywhere in the month, the grid or its list
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above
    <div
      className="bg-background phone-sideways:flex-row flex h-full flex-col"
      onKeyDown={closeList}
    >
      {/* On a phone a sideways swipe goes to the next month. */}
      <div
        className={cn(
          STRIP_CLASS,
          "phone:grid phone:grid-rows-[minmax(0,1fr)] phone-sideways:w-1/2 contents"
        )}
        onScroll={onSwipe}
        // biome-ignore lint/suspicious/noUnknownAttribute: new in React 19
        onScrollEnd={onSwipe}
        ref={stripRef}
      >
        {months.map(({ isDrawn, month, pageSlot, weeks }) => {
          const left = `${pageSlot * 100}%`;
          if (!isDrawn) {
            return (
              <div
                className={cn(PAGE_CLASS, "relative col-start-1 row-start-1")}
                key={pageSlot}
                style={{ left }}
              />
            );
          }
          const inView = pageSlot === slot;
          const opensOn = inView ? selected : monthDate(month, today);
          return (
            // Laid out as a flex column of 7-column grids, not as a table. One
            // day is a Tab stop; the arrow keys move between them.
            <table
              aria-label={opensOn.toLocaleString(undefined, {
                month: "long",
                year: "numeric",
              })}
              className={cn(
                PAGE_CLASS,
                "phone:relative phone:col-start-1 phone:row-start-1 flex min-h-0 flex-1 flex-col",
                // The line between two months in mid-swipe. At rest it is just
                // outside the strip.
                inView &&
                  "phone:shadow-[1px_0_var(--border),-1px_0_var(--border)]"
              )}
              inert={!inView}
              key={pageSlot}
              style={{ left }}
            >
              <thead className="block">
                <tr className="grid grid-cols-7 border-b">
                  {weeks[0]?.map((day) => (
                    <th
                      className="text-muted-foreground py-1 text-xs font-normal"
                      key={day.dayOfWeek}
                      scope="col"
                    >
                      {day.toLocaleString(undefined, { weekday: "short" })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody
                className="flex min-h-0 flex-1 flex-col"
                ref={inView ? measureWeeks : undefined}
              >
                {weeks.map((week) => (
                  <WeekRow
                    items={items}
                    key={week[0]?.toString()}
                    lines={lines}
                    month={month}
                    onMove={moveSelection}
                    onPick={pick}
                    selected={opensOn}
                    today={today}
                    trackSelected={inView ? trackSelected : undefined}
                    week={week}
                  />
                ))}
              </tbody>
            </table>
          );
        })}
      </div>
      {isListOpen ? (
        <DayList
          day={selected}
          items={items}
          lastLoaded={lastDay}
          onClose={() => {
            setListWanted(false);
            selectedButton.current?.focus();
          }}
          onOpenDay={() => openDay(selected)}
          timeZone={timeZone}
          today={today}
        />
      ) : null}
    </div>
  );
}

function WeekRow({
  items,
  lines,
  month,
  onMove,
  onPick,
  selected,
  today,
  trackSelected,
  week,
}: {
  items: ItemsByDay;
  /** How many bars a day has room for; none draws dots. */
  lines: number;
  month: Temporal.PlainYearMonth;
  onMove: (event: KeyboardEvent) => void;
  onPick: (day: Temporal.PlainDate) => void;
  selected: Temporal.PlainDate;
  today: Temporal.PlainDate;
  trackSelected?: (button: HTMLButtonElement | null) => void;
  week: Temporal.PlainDate[];
}) {
  const { bars, days } = weekBars(week, items, lines, month);
  const lineTop = (line: number) =>
    NUMBER_ROW_PX + line * (BAR_PX + BAR_GAP_PX);
  // Over the whole row (the row is its positioned parent), in its first
  // cell, as a row holds only cells. The days' labels count what is on
  // them: screen readers skip the bars.
  const decor = (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {lines > 0
        ? bars.map((bar) => (
            <div
              className={cn("absolute", bar.isOutside && "opacity-40")}
              key={bar.key}
              style={{
                height: BAR_PX,
                left: daysWide(bar.column),
                // A bar that runs on meets its next part.
                paddingLeft: bar.continuesBefore ? 0 : 2,
                paddingRight: bar.continuesAfter ? 0 : 2,
                top: lineTop(bar.line),
                width: daysWide(bar.days),
              }}
            >
              <MonthBar bar={bar} />
            </div>
          ))
        : days.map(({ dots }, column) => (
            <div
              className={cn(
                "phone:mt-1 absolute flex justify-center gap-[3px]",
                week[column]?.month !== month.month && "opacity-40"
              )}
              key={week[column]?.toString()}
              style={{
                left: daysWide(column),
                top: NUMBER_ROW_PX + 2,
                width: daysWide(1),
              }}
            >
              {dots.map((dot) => (
                <Dot item={dot} key={itemKey(dot)} />
              ))}
            </div>
          ))}
      {lines > 0
        ? days.map(({ more, moreLine }, column) =>
            more > 0 ? (
              <span
                className={cn(
                  "text-muted-foreground absolute pl-1.5 text-[11px] leading-[18px]",
                  week[column]?.month !== month.month && "opacity-40"
                )}
                key={week[column]?.toString()}
                style={{ left: daysWide(column), top: lineTop(moreLine) }}
              >
                +{more}
              </span>
            ) : null
          )
        : null}
    </div>
  );
  return (
    <tr className="phone:h-12 phone:flex-initial phone-sideways:h-auto phone-sideways:flex-1 relative grid min-h-0 flex-1 grid-cols-7 border-b last:border-b-0">
      {week.map((day, column) => {
        const isSelected = day.equals(selected);
        const isToday = day.equals(today);
        const count = days[column]?.count ?? 0;
        return (
          <td className="border-r p-0 last:border-r-0" key={day.toString()}>
            <button
              aria-current={isToday ? "date" : undefined}
              aria-label={[
                isToday ? "Today" : null,
                longDay(day),
                count === 0
                  ? "nothing planned"
                  : `${count} ${count === 1 ? "item" : "items"}`,
              ]
                .filter(Boolean)
                .join(", ")}
              aria-pressed={isSelected}
              className={cn(
                "hover:bg-accent/40 focus-visible:ring-ring/60 flex size-full justify-center pt-1 outline-none focus-visible:ring-2 focus-visible:ring-inset",
                isSelected && "bg-accent/60",
                day.month !== month.month && "opacity-40"
              )}
              onClick={() => onPick(day)}
              onKeyDown={onMove}
              ref={isSelected ? trackSelected : undefined}
              tabIndex={isSelected ? 0 : -1}
              type="button"
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs font-medium",
                  isToday && "bg-primary text-primary-foreground"
                )}
              >
                {day.day}
              </span>
            </button>
            {column === 0 ? decor : null}
          </td>
        );
      })}
    </tr>
  );
}

function useEventBackground(source: GoogleEventSource) {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  return resolveGoogleEventColors({
    calendarBackgroundColor: source.calendarBackgroundColor,
    calendarForegroundColor: source.calendarForegroundColor,
    colorId: source.event.colorId,
    palette: palette?.event,
  }).background;
}

/** Inline, over event-surface's own border and start bar: an open end has neither. */
function openEnds({ continuesAfter, continuesBefore }: WeekBar): CSSProperties {
  return {
    ...(continuesBefore && { borderLeftWidth: 0, boxShadow: "none" }),
    ...(continuesAfter && { borderRightWidth: 0 }),
  };
}

const BAR_CLASS =
  "block h-full truncate rounded-[4px] pr-1 text-[11px] leading-4 font-medium";

function MonthBar({ bar }: { bar: WeekBar }) {
  const ends = cn(
    bar.continuesBefore && "rounded-l-none",
    bar.continuesAfter && "rounded-r-none"
  );
  if ("task" in bar.bar.item) {
    const { task } = bar.bar.item;
    const swatch = taskMarkSwatch(task);
    const ink = tagInk(swatch);
    const isDone = task.status === "done";
    return (
      <span
        className={cn(
          BAR_CLASS,
          "event-surface pl-1",
          ends,
          isDone && "line-through opacity-60"
        )}
        style={{ ...eventColor(swatch), ...openEnds(bar), boxShadow: "none" }}
      >
        <span
          aria-hidden
          className="mr-1 inline-block size-2 rounded-[2px] border"
          style={{
            backgroundColor: isDone ? ink : undefined,
            borderColor: ink,
          }}
        />
        {task.title}
      </span>
    );
  }
  return <EventBar bar={bar} ends={ends} source={bar.bar.item.source} />;
}

function EventBar({
  bar,
  ends,
  source,
}: {
  bar: WeekBar;
  ends: string;
  source: GoogleEventSource;
}) {
  const background = useEventBackground(source);
  return (
    <span
      className={cn(
        BAR_CLASS,
        "event-surface pl-2",
        ends,
        eventReply(source.event) === "declined" && "line-through"
      )}
      style={{ ...eventColor(background), ...openEnds(bar) }}
    >
      {eventTitle(source.event)}
    </span>
  );
}

/** A day's item while the weeks are too short for bars. */
function Dot({ item }: { item: DayItem }) {
  if ("task" in item.item) {
    return (
      <span
        className="size-[5px] rounded-[1px]"
        style={{ backgroundColor: tagInk(taskMarkSwatch(item.item.task)) }}
      />
    );
  }
  if (item.type === "workout") {
    return null;
  }
  return <EventDot source={item.item.source} />;
}

function EventDot({ source }: { source: GoogleEventSource }) {
  const color = useEventBackground(source);
  return (
    <span
      className="size-[5px] rounded-full bg-(--event)"
      style={eventColor(color)}
    />
  );
}

/**
 * The selected day's items, under the grid. An empty day lists the next
 * days with something, up to the last day loaded.
 */
function DayList({
  day,
  items,
  lastLoaded,
  onClose,
  onOpenDay,
  timeZone,
  today,
}: {
  day: Temporal.PlainDate;
  items: ItemsByDay;
  lastLoaded: Temporal.PlainDate;
  onClose: () => void;
  onOpenDay: () => void;
  timeZone: string;
  today: Temporal.PlainDate;
}) {
  const rows = dayItemsInOrder(day.toString(), items);
  const planned =
    rows.length === 0
      ? nextPlannedDays(day, items, NEXT_DAYS).filter(
          (next) => Temporal.PlainDate.compare(next.day, lastLoaded) <= 0
        )
      : [];
  const itemList = (dayRows: DayItem[]) => (
    <ul className="py-1">
      {dayRows.map((row) => (
        <li key={itemKey(row)}>
          <DayItemRow row={row} timeZone={timeZone} />
        </li>
      ))}
    </ul>
  );
  return (
    <section
      aria-label={longDay(day)}
      className="phone:h-auto phone:min-h-1/3 phone:min-w-0 phone:flex-1 phone-sideways:border-t-0 phone-sideways:border-l flex h-2/5 shrink-0 flex-col border-t"
    >
      <div className="flex items-center gap-1 px-2 py-1.5">
        <Button className="gap-1.5" onClick={onOpenDay} variant="ghost">
          {formatDayLabel(day, today)}
          {Math.abs(today.until(day).days) <= 1 ? (
            <span className="text-muted-foreground font-normal">
              {day.toLocaleString(undefined, {
                day: "numeric",
                month: "short",
                weekday: "short",
              })}
            </span>
          ) : null}
          <ChevronRight className="text-muted-foreground size-3.5" />
        </Button>
        <Button
          aria-keyshortcuts="Escape"
          aria-label="Close the day's list"
          className="text-muted-foreground phone:hidden ml-auto"
          onClick={onClose}
          size="icon"
          variant="ghost"
        >
          <X />
        </Button>
      </div>
      {/* Another day starts at its top. */}
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        key={day.toString()}
      >
        {rows.length > 0 ? (
          itemList(rows)
        ) : (
          <>
            <p className="text-muted-foreground px-3 py-2 text-sm">
              Nothing planned
            </p>
            {planned.length === 0 ? (
              <p className="text-muted-foreground px-3 text-xs">
                Nothing else planned through{" "}
                {lastLoaded.toLocaleString(undefined, {
                  day: "numeric",
                  month: "short",
                })}
              </p>
            ) : (
              planned.map((next) => (
                <div key={next.day.toString()}>
                  <h3 className="text-muted-foreground border-b px-3 pt-3 pb-1 text-xs font-medium">
                    {formatDayLabel(next.day, today)}
                  </h3>
                  {itemList(next.rows)}
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}
