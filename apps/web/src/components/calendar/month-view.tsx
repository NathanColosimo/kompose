import { itemKey } from "@kompose/state/agenda-rows";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { GoogleEventSource } from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import type { WeekBar } from "@kompose/state/month-grid";
import { monthGridWeeks, weekBars } from "@kompose/state/month-grid";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { KeyboardEvent } from "react";
import { useState } from "react";
import { flushSync } from "react-dom";
import type { Temporal } from "temporal-polyfill";
import { cn } from "@/lib/utils";
import {
  openMonthDayAtom,
  selectedDateAtom,
} from "@/state/calendar-navigation";
import { CalendarListRow, useCalendarItems } from "./calendar-list";
import { eventColor } from "./events/block-content";
import { useEventColor } from "./events/calendar-event-popover";
import { taskSurface } from "./events/task-event";

function EventBar({ source }: { source: GoogleEventSource }) {
  const color = useEventColor(source);
  return (
    <span
      className="event-surface block truncate rounded-sm pl-2"
      style={eventColor(color)}
    >
      {source.event.summary || "(No title)"}
    </span>
  );
}
function Bar({ bar }: { bar: WeekBar["bar"] }) {
  if ("source" in bar.item) {
    return <EventBar source={bar.item.source} />;
  }
  const { task } = bar.item;
  const surface = taskSurface(task);
  return (
    <span
      className={cn(
        "block truncate rounded-sm",
        surface.className,
        task.status === "done" && "line-through"
      )}
      style={surface.style}
    >
      {task.title}
    </span>
  );
}

const steps = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowUp", -7],
  ["ArrowDown", 7],
]);

export function MonthView() {
  const [selected, select] = useAtom(selectedDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const openDay = useSetAtom(openMonthDayAtom);
  const month = selected.toPlainYearMonth();
  const weeks = monthGridWeeks(month);
  const first = weeks[0][0];
  const { items, loading, error } = useCalendarItems(first, weeks[5][6]);
  const [listed, setListed] = useState<Temporal.PlainDate | null>(null);
  if (listed && !listed.equals(selected)) {
    setListed(null);
  }
  const open = listed?.equals(selected);
  const rows = open ? dayItemsInOrder(selected.toString(), items) : [];

  function pick(day: Temporal.PlainDate, more = false) {
    if (!more && open && day.equals(selected)) {
      flushSync(() => openDay());
      document.querySelector<HTMLElement>("#calendar-view")?.focus();
      return;
    }
    flushSync(() => {
      select(day);
      setListed(day);
    });
    document
      .querySelector<HTMLElement>(`#day-${day}`)
      ?.focus({ preventScroll: true });
  }

  function move(e: KeyboardEvent, day: Temporal.PlainDate) {
    if (e.key === "Escape") {
      setListed(null);
      return;
    }
    const days = steps.get(e.key);
    if (!days) {
      return;
    }
    e.preventDefault();
    const next = day.add({ days });
    const id = `#day-${next}`;
    if (!document.querySelector<HTMLElement>(id)) {
      flushSync(() => {
        select(next);
        setListed(null);
      });
    }
    document.querySelector<HTMLElement>(id)?.focus();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="text-muted-foreground grid grid-cols-7 py-1.5 text-center text-xs">
        {weeks[0].map((day) => (
          <span key={day.toString()}>
            {day.toLocaleString(undefined, { weekday: "short" })}
          </span>
        ))}
      </div>
      <table aria-label="Month" className="grid min-h-0 flex-1 grid-rows-6">
        <tbody className="contents">
          {weeks.map((week) => {
            const { bars, days } = weekBars(week, items, 4, month);
            return (
              <tr
                className="relative grid grid-cols-7 border-t"
                key={week[0].toString()}
                style={{ containerType: "size" }}
              >
                {week.map((day, i) => {
                  const date = day.toString();
                  const active = selected.equals(day);
                  const info = days[i];
                  return (
                    <td className="relative min-w-0 border-r p-0" key={date}>
                      <button
                        aria-label={day.toLocaleString(undefined, {
                          dateStyle: "full",
                        })}
                        aria-pressed={Boolean(active && open)}
                        className={cn(
                          "focus-visible:ring-ring hover:bg-accent flex size-full flex-col items-center pt-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset",
                          active && open && "bg-accent",
                          day.month !== month.month &&
                            "text-muted-foreground/60"
                        )}
                        id={`day-${date}`}
                        onClick={() => pick(day)}
                        onKeyDown={(e) => move(e, day)}
                        tabIndex={active ? 0 : -1}
                        type="button"
                      >
                        <span
                          className={cn(
                            "grid size-5 place-items-center rounded-full tabular-nums",
                            today.equals(day) &&
                              "bg-primary text-primary-foreground"
                          )}
                        >
                          {day.day}
                        </span>
                        <span
                          aria-hidden
                          className="hidden gap-1 pt-1 [@container(height<90px)]:flex"
                        >
                          {info.dots.map((dot) => (
                            <span
                              className="size-1.5 overflow-hidden rounded-full *:h-full *:rounded-full *:text-transparent"
                              key={itemKey(dot)}
                            >
                              <Bar bar={dot} />
                            </span>
                          ))}
                        </span>
                      </button>
                      {info.more > 0 ? (
                        <button
                          className="text-muted-foreground hover:text-foreground absolute left-1 rounded-sm px-1 text-[11px] leading-4 [@container(height<90px)]:hidden"
                          onClick={() => pick(day, true)}
                          style={{ top: 24 + info.moreLine * 17 }}
                          tabIndex={-1}
                          type="button"
                        >
                          +{info.more}
                        </button>
                      ) : null}
                    </td>
                  );
                })}
                <td
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-6 grid auto-rows-[17px] grid-cols-7 p-0 text-[11px] leading-[14px] [@container(height<90px)]:hidden"
                >
                  {bars.map((bar) => (
                    <div
                      className={cn(
                        "mx-0.5 min-w-0",
                        bar.isOutside && "opacity-50",
                        bar.continuesBefore && "ml-0 *:rounded-l-none",
                        bar.continuesAfter && "mr-0 *:rounded-r-none"
                      )}
                      key={bar.key}
                      style={{
                        gridColumn: `${bar.column + 1} / span ${bar.days}`,
                        gridRow: bar.line + 1,
                      }}
                    >
                      <Bar bar={bar.bar} />
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error ? (
        <p className="text-destructive p-2 text-sm" role="alert">
          Some items couldn’t be loaded.
        </p>
      ) : null}
      {open ? (
        <section
          className="h-[26%] min-h-32 overflow-y-auto border-t px-3 pb-2"
          key={selected.toString()}
        >
          <h2 className="bg-background sticky top-0 z-10 px-3 py-2 text-sm font-medium">
            {selected.toLocaleString(undefined, { dateStyle: "full" })}
          </h2>
          {rows.map((row) => (
            <CalendarListRow key={itemKey(row)} row={row} />
          ))}
          {loading || error || rows.length ? null : (
            <p className="text-muted-foreground px-3 text-sm">
              Nothing planned
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
