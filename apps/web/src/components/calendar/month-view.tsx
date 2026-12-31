import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { dayRowKey, itemKey } from "@kompose/state/agenda-rows";
import {
  currentDateAtom,
  monthWindows,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { GoogleEventSource, ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import type { WeekBar } from "@kompose/state/month-grid";
import {
  MONTH_WEEKS,
  monthGridWeeks,
  nextPlannedDays,
  weekBars,
} from "@kompose/state/month-grid";
import {
  dateForRelativeLabel,
  formatDayLabel,
  formatLongDay,
} from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronRight, X } from "lucide-react";
import type {
  CSSProperties,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
  Ref,
} from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { openDayFromMonthAtom, WEEK_DAYS } from "@/state/calendar-navigation";
import { DayItemRow } from "./day-item-row";
import { DayRows, useOpenRows } from "./day-rows";
import { barEnds } from "./event-position";
import { eventColor } from "./events/block-content";
import { taskInk, taskSurface } from "./events/task-event";
import { useEventBackground } from "./events/use-event-background";
import { GridEditContext } from "./time-grid/grid-edit";
import { useDayItems } from "./use-day-items";

/** In rem, to grow with the text: the day number's row, then its bars. */
const NUMBER_ROW = 1.625;
const BAR = 1.125;
const BAR_GAP = 0.125;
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

const lineTop = (line: number) => `${NUMBER_ROW + line * (BAR + BAR_GAP)}rem`;

/** A bar's place in its week's row. */
const barPlace = ({ column, days, line }: WeekBar) => ({
  left: daysWide(column),
  top: lineTop(line),
  width: daysWide(days),
});

/**
 * The selected date's month, in place of the hours grid: six weeks from
 * Sunday, each day's items as bars with "+N" for the rest. A click on a bar
 * opens the item. A click (or Enter) on a day lists its items beside it
 * (under the grid, where that is narrow); on the day listed, it opens that
 * day. Arrow keys move the day, Escape closes the list.
 */
export function MonthView() {
  const [selected, setSelected] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const openDay = useSetAtom(openDayFromMonthAtom);
  const [isListOpen, setListOpen] = useState(false);

  const monthKey = selected.toPlainYearMonth().toString();
  const weeks = useMemo(
    () => monthGridWeeks(Temporal.PlainYearMonth.from(monthKey)),
    [monthKey]
  );
  const firstDay = weeks[0][0];
  const lastDay = weeks[MONTH_WEEKS - 1][WEEK_DAYS - 1];
  const windows = useMemo(
    () => monthWindows(firstDay, lastDay, timeZone),
    [firstDay, lastDay, timeZone]
  );
  const { items } = useDayItems(windows);

  // How many bars a day has room for, from the weeks' drawn height.
  const [weekHeight, setWeekHeight] = useState<number | null>(null);
  const [rem, setRem] = useState(16);
  const measureWeeks = useCallback((weeksElement: HTMLElement | null) => {
    if (!weeksElement) {
      return;
    }
    const measure = () => {
      setWeekHeight(weeksElement.getBoundingClientRect().height / MONTH_WEEKS);
      const { fontSize } = getComputedStyle(document.documentElement);
      setRem(Number.parseFloat(fontSize));
    };
    // Before the first paint, or its bars would come after it.
    measure();
    // Larger text makes the weekday names taller, and so the weeks lower.
    const observer = new ResizeObserver(measure);
    observer.observe(weeksElement);
    return () => observer.disconnect();
  }, []);
  const lines =
    weekHeight === null
      ? 0
      : Math.floor((weekHeight / rem - NUMBER_ROW) / (BAR + BAR_GAP));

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
    setListOpen(true);
  };

  // The calendar's own arrow keys (calendar-hotkeys.tsx) skip a key
  // handled here.
  const moveSelection = (event: KeyboardEvent, from: Temporal.PlainDate) => {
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
    setSelected(from.add({ days: step }));
  };

  const closeList = () => {
    setListOpen(false);
    selectedButton.current?.focus();
  };

  // An editor in the list handles its own Escape first.
  const handleEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || !isListOpen) {
      return;
    }
    event.preventDefault();
    closeList();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from anywhere in the month, the grid or its list
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above
    <div
      className="bg-background @container relative flex h-full flex-col"
      onKeyDown={handleEscape}
    >
      {/* Laid out as a flex column of 7-column grids, not as a table. One
          day is a Tab stop; the arrow keys move between them. */}
      <table
        aria-label={selected.toLocaleString(undefined, {
          month: "long",
          year: "numeric",
        })}
        className="flex min-h-0 flex-1 flex-col"
      >
        <thead className="block">
          <tr className="grid grid-cols-7 border-b">
            {weeks[0].map((day) => (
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
        <tbody className="flex min-h-0 flex-1 flex-col" ref={measureWeeks}>
          {weeks.map((week) => (
            <WeekRow
              items={items}
              key={week[0].toString()}
              lines={lines}
              month={selected.toPlainYearMonth()}
              onMove={moveSelection}
              onPick={pick}
              selected={selected}
              timeZone={timeZone}
              today={today}
              trackSelected={trackSelected}
              week={week}
            />
          ))}
        </tbody>
      </table>
      {isListOpen ? (
        <DayList
          day={selected}
          items={items}
          lastLoaded={lastDay}
          onClose={closeList}
          onOpenDay={() => openDay(selected)}
          place={besideDay(firstDay.until(selected).days, weekHeight ?? 0)}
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
  timeZone,
  today,
  trackSelected,
  week,
}: {
  items: ItemsByDay;
  /** How many bars a day has room for; none draws dots. */
  lines: number;
  month: Temporal.PlainYearMonth;
  onMove: (event: KeyboardEvent, from: Temporal.PlainDate) => void;
  onPick: (day: Temporal.PlainDate) => void;
  selected: Temporal.PlainDate;
  timeZone: string;
  today: Temporal.PlainDate;
  trackSelected: (button: HTMLButtonElement | null) => void;
  week: Temporal.PlainDate[];
}) {
  const { bars, days } = weekBars(week, items, lines, month);
  /** The newest first. */
  const [pressed, setPressed] = useState<Pressed[]>([]);
  const pressedRow = useRef<HTMLDivElement>(null);
  /** Hands a click, or a right click, to the bar's row. */
  const press = (event: MouseEvent<HTMLButtonElement>, bar: WeekBar) => {
    event.preventDefault();
    // The day's own button: the bars are hidden from screen readers.
    const button = event.currentTarget
      .closest("tr")
      ?.querySelectorAll<HTMLButtonElement>("td > button")[bar.column];
    // A closed menu gives the focus back to what had it.
    button?.focus({ preventScroll: true });
    const day = week[bar.column]?.toString() ?? "";
    const rows = dayItemsInOrder(day, items);
    const row = rows.find((other) => itemKey(other) === itemKey(bar.bar));
    const openKey = dayRowKey(row ?? bar.bar, rows);
    flushSync(() =>
      setPressed((others) => [
        { bar, button, day, openKey },
        ...others.filter(
          (other) => other.day !== day || other.openKey !== openKey
        ),
      ])
    );
    pressedRow.current
      ?.querySelector("button")
      ?.dispatchEvent(new window.MouseEvent(event.type, event.nativeEvent));
  };
  // Over the whole row (the row is its positioned parent), in its first
  // cell, as a row holds only cells. The days' labels count what is on
  // them: screen readers skip the bars.
  const decor = (
    // Over the days' buttons, where a dimmed one would cover it.
    <div aria-hidden className="pointer-events-none absolute inset-0 z-1">
      {pressed.map((row, index) => (
        <PressedRow
          {...row}
          items={items}
          key={`${row.day}-${row.openKey}`}
          ref={index === 0 ? pressedRow : undefined}
          timeZone={timeZone}
        />
      ))}
      {lines > 0
        ? bars.map((bar) => (
            <button
              // Too low for a finger: a tap lists the day.
              className={cn(
                "absolute pointer-fine:pointer-events-auto",
                bar.isOutside && "opacity-40"
              )}
              key={bar.key}
              onClick={(event) => press(event, bar)}
              onContextMenu={(event) => press(event, bar)}
              style={{
                ...barPlace(bar),
                height: `${BAR}rem`,
                // A bar that runs on meets its next part.
                paddingLeft: bar.continuesBefore ? 0 : 2,
                paddingRight: bar.continuesAfter ? 0 : 2,
              }}
              tabIndex={-1}
              type="button"
            >
              <MonthBar bar={bar} />
            </button>
          ))
        : days.map(({ dots }, column) => (
            <div
              className={cn(
                "absolute flex justify-center gap-[3px]",
                week[column].month !== month.month && "opacity-40"
              )}
              key={week[column].toString()}
              style={{
                left: daysWide(column),
                // Not past the week's end in a very low one.
                top: `min(${NUMBER_ROW + BAR_GAP}rem, 100% - 8px)`,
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
                  "text-muted-foreground absolute pl-1.5 text-[0.6875rem] leading-4.5",
                  week[column].month !== month.month && "opacity-40"
                )}
                key={week[column].toString()}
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
    <tr className="relative grid min-h-0 flex-1 grid-cols-7 border-b last:border-b-0">
      {week.map((day, column) => {
        const isSelected = day.equals(selected);
        const isToday = day.equals(today);
        const count = days[column].count;
        return (
          <td className="border-r p-0 last:border-r-0" key={day.toString()}>
            <button
              aria-current={isToday ? "date" : undefined}
              aria-label={[
                isToday ? "Today" : null,
                formatLongDay(day),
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
              onKeyDown={(event) => onMove(event, day)}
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

interface Pressed {
  bar: WeekBar;
  button?: HTMLButtonElement;
  day: string;
  openKey: string;
}

/**
 * A pressed bar, as its row of the day's list: unseen, but with the item's
 * editor and menu, which in every bar would slow turning the page. It stays
 * when its bar moves or goes, and when another is pressed: its editor may
 * still be saving, and needed if that fails.
 */
function PressedRow({
  bar,
  button,
  day,
  items,
  openKey,
  ref,
  timeZone,
}: Pressed & {
  items: ItemsByDay;
  ref?: Ref<HTMLDivElement>;
  timeZone: string;
}) {
  const { keepRow, shown } = useOpenRows(items);
  const rows = dayItemsInOrder(day, shown);
  const row = rows.find((other) => dayRowKey(other, rows) === openKey);
  return row ? (
    <div className="invisible absolute" ref={ref} style={barPlace(bar)}>
      <GridEditContext
        value={() => {
          const letGo = keepRow(day, openKey, row);
          return () => {
            letGo();
            // The editor would give the focus to its row, which is unseen.
            if (document.activeElement === document.body) {
              button?.focus({ preventScroll: true });
            }
          };
        }}
      >
        <DayItemRow row={row} timeZone={timeZone} />
      </GridEditContext>
    </div>
  ) : null;
}

const BAR_CLASS =
  "@container flex size-full items-center gap-1 rounded-[4px] pr-1 text-left text-[0.6875rem] leading-4 font-medium";

function MonthBar({ bar }: { bar: WeekBar }) {
  const { item } = bar.bar;
  const time =
    "start" in item && !bar.continuesBefore ? (
      <span
        className={cn(
          "text-foreground/80 dark:text-foreground/70 shrink-0 font-normal tabular-nums @max-[6.5rem]:hidden",
          // At the end of two days, it would seem the second day's.
          bar.days === 1 && "ml-auto"
        )}
      >
        {formatTime(item.start)}
      </span>
    ) : null;
  if ("source" in item) {
    return (
      <EventBar bar={bar} source={item.source}>
        {time}
      </EventBar>
    );
  }
  const { task } = item;
  const isDone = task.status === "done";
  const surface = taskSurface(task);
  const ends = barEnds(bar);
  return (
    <span
      className={cn(
        BAR_CLASS,
        surface.className,
        ends.className,
        isDone && "line-through opacity-60"
      )}
      style={{ ...surface.style, ...ends.style }}
    >
      <span
        className={cn(
          "border-foreground/60 size-2 shrink-0 rounded-[2px] border",
          isDone && "bg-foreground/60"
        )}
      />
      <span className="truncate">{task.title}</span>
      {time}
    </span>
  );
}

function EventBar({
  bar,
  children,
  source,
}: {
  bar: WeekBar;
  /** Its time. */
  children: ReactNode;
  source: GoogleEventSource;
}) {
  const background = useEventBackground(source);
  const ends = barEnds(bar);
  return (
    <span
      className={cn(BAR_CLASS, "event-surface pl-2", ends.className)}
      style={{ ...eventColor(background), ...ends.style }}
    >
      <span
        className={cn(
          "truncate",
          eventReply(source.event) === "declined" && "line-through"
        )}
      >
        {eventTitle(source.event)}
      </span>
      {children}
    </span>
  );
}

/** A day's item while the weeks are too short for bars. */
function Dot({ item }: { item: WeekBar["bar"] }) {
  if ("task" in item.item) {
    return (
      <span
        className="size-[5px] rounded-[1px]"
        style={{ backgroundColor: taskInk(item.item.task) }}
      />
    );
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
 * Beside a day of the grid, on the side with more columns (three at least,
 * which the list fits in; the left when they are equal, which leaves the next
 * day in reach) and, along it, in the direction with more weeks.
 */
function besideDay(index: number, weekHeight: number) {
  const column = index % 7;
  const week = Math.floor(index / 7);
  const isLeft = column >= 3;
  const isUp = week >= MONTH_WEEKS / 2;
  const weeks = isUp ? week + 1 : MONTH_WEEKS - week;
  return {
    "--room": `${weeks * weekHeight - 8}px`,
    bottom: isUp ? (MONTH_WEEKS - weeks) * weekHeight : undefined,
    left: isLeft ? undefined : daysWide(column + 1),
    right: isLeft ? daysWide(7 - column) : undefined,
    top: isUp ? undefined : `calc(100% - ${weeks * weekHeight}px)`,
  } as CSSProperties;
}

/**
 * The selected day's items. An empty day lists the next days with
 * something, up to the last day loaded.
 */
function DayList({
  day,
  items,
  lastLoaded,
  onClose,
  onOpenDay,
  place,
  timeZone,
  today,
}: {
  day: Temporal.PlainDate;
  items: ItemsByDay;
  lastLoaded: Temporal.PlainDate;
  onClose: () => void;
  onOpenDay: () => void;
  /** Where it goes beside its day. */
  place: CSSProperties;
  timeZone: string;
  today: Temporal.PlainDate;
}) {
  const { keepRow, left, shown } = useOpenRows(items);
  const rows = dayItemsInOrder(day.toString(), shown);
  const date = dateForRelativeLabel(day, today.until(day).days);
  const planned =
    rows.length === 0
      ? nextPlannedDays(day, shown, NEXT_DAYS).filter(
          (next) => Temporal.PlainDate.compare(next.day, lastLoaded) <= 0
        )
      : [];
  return (
    <section
      aria-label={formatLongDay(day)}
      className="@2xl:bg-popover flex h-2/5 shrink-0 flex-col border-t outline-none @2xl:absolute @2xl:z-10 @2xl:mx-1 @2xl:h-auto @2xl:max-h-(--room) @2xl:w-[min(24rem,300%/7-0.5rem)] @2xl:rounded-lg @2xl:border @2xl:shadow-md"
      style={place}
      // A click between its rows puts the focus here, so Escape still closes it.
      tabIndex={-1}
    >
      <div className="flex items-center gap-1 px-2 py-1.5">
        <Button className="gap-1.5" onClick={onOpenDay} variant="ghost">
          {formatDayLabel(day, today)}
          {date ? (
            <span className="text-muted-foreground font-normal">{date}</span>
          ) : null}
          <ChevronRight className="text-muted-foreground size-3.5" />
        </Button>
        <Button
          aria-keyshortcuts="Escape"
          aria-label="Close the day's list"
          className="text-muted-foreground ml-auto"
          onClick={onClose}
          size="icon"
          variant="ghost"
        >
          <X />
        </Button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        key={day.toString()}
      >
        {rows.length > 0 ? (
          <DayRows
            day={day}
            keepRow={keepRow}
            left={left}
            rows={rows}
            timeZone={timeZone}
          />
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
                  <DayRows
                    day={next.day}
                    keepRow={keepRow}
                    left={left}
                    rows={next.rows}
                    timeZone={timeZone}
                  />
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}
