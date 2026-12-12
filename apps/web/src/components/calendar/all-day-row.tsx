"use client";
import { allDayLayout, MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import type { AllDayGoogleEvent, ByDay } from "@kompose/state/day-items";
import { allDayKey } from "@kompose/state/day-items";
import type { Temporal } from "temporal-polyfill";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { eventColor } from "./events/block-content";
import {
  CalendarEventPopover,
  useEventColor,
} from "./events/calendar-event-popover";
import { COLUMN_FREE_STRIP } from "./time-grid/day-column";

export function AllDayRow({
  days,
  byDay,
}: {
  days: Temporal.PlainDate[];
  byDay: ByDay<AllDayGoogleEvent>;
}) {
  const { bars, hidden } = allDayLayout({
    byDay,
    count: days.length,
    firstSlot: 0,
    days: days.map((date, slot) => ({ date, key: date.toString(), slot })),
  });
  return (
    <div
      className="grid min-h-7 gap-y-1 border-t py-1"
      style={{ gridTemplateColumns: `repeat(${days.length},minmax(0,1fr))` }}
    >
      {bars.map(
        ({ item, lane, slot, days: span, continuesBefore, continuesAfter }) => {
          if (lane >= MAX_ALL_DAY_LANES || "task" in item) {
            return null;
          }
          return (
            <div
              className="min-w-0 pl-px"
              key={allDayKey(item)}
              style={{
                gridColumn: `${slot + 1} / span ${span}`,
                gridRow: lane + 1,
                paddingRight: continuesAfter ? 0 : COLUMN_FREE_STRIP + 1,
              }}
            >
              <AllDayEventChip
                className={cn(
                  continuesBefore && "rounded-l-none",
                  continuesAfter && "rounded-r-none"
                )}
                item={item}
              />
            </div>
          );
        }
      )}
      {days.map((day, slot) => {
        const count = hidden[slot];
        if (!count) {
          return null;
        }
        return (
          <div
            className="flex"
            key={day.toString()}
            style={{ gridColumn: slot + 1, gridRow: MAX_ALL_DAY_LANES + 1 }}
          >
            <AllDayOverflow
              count={count}
              day={day}
              items={byDay.get(day.toString()) ?? []}
            />
          </div>
        );
      })}
    </div>
  );
}
/** "+N more" for a day's all-day row: opens the day's full list. */
function AllDayOverflow({
  count,
  day,
  items,
}: {
  count: number;
  day: Temporal.PlainDate;
  items: AllDayGoogleEvent[];
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="text-muted-foreground hover:bg-muted hover:text-foreground rounded-sm px-1 text-[11px]"
          type="button"
        >
          +{count} more
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1.5 p-2">
        <p className="text-muted-foreground px-1 text-xs font-medium">
          {day.toLocaleString(undefined, {
            day: "numeric",
            month: "long",
            weekday: "long",
          })}
        </p>
        {items.map((item) => (
          <AllDayEventChip item={item} key={allDayKey(item)} />
        ))}
      </PopoverContent>
    </Popover>
  );
}

function AllDayEventChip({
  className,
  item,
}: {
  className?: string;
  item: AllDayGoogleEvent;
}) {
  const background = useEventColor(item.source);
  return (
    <CalendarEventPopover item={item}>
      <button
        className={cn(
          "event-surface block w-full max-w-full truncate rounded-[4px] py-0.5 pr-1.5 pl-2 text-left text-[11px] leading-4 font-medium",
          className
        )}
        style={eventColor(background)}
        type="button"
      >
        {item.source.event.summary || "(No title)"}
      </button>
    </CalendarEventPopover>
  );
}
