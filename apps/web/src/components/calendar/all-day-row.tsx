"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { allDayLayout, MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import { commandBarItemOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { AllDayGoogleEvent, ByDay } from "@kompose/state/day-items";
import { eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { Temporal } from "temporal-polyfill";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { DayItemRow } from "./day-item-row";
import { ownPresses } from "./dnd/helpers";
import { googleItemKey, useIsItemMoving } from "./dnd/moving-item";
import type { DragData } from "./dnd/types";
import { eventColor } from "./events/block-content";
import { EventEditPopover } from "./events/event-edit-popover";
import { COLUMN_FREE_STRIP } from "./time-grid/day-column";

/**
 * The all-day events of the days shown: one bar per event across its days,
 * in two lanes, and per day "+N more" for the rest. Every loaded day goes
 * into the layout, not only those shown, so a bar knows when its event
 * goes on past the first or last day.
 */
export function AllDayRow({
  days,
  byDay,
  timeZone,
}: {
  days: Temporal.PlainDate[];
  byDay: ByDay<AllDayGoogleEvent>;
  timeZone: string;
}) {
  const { bars, hidden } = useMemo(
    () =>
      allDayLayout({
        byDay,
        count: days.length,
        days: days.map((date, slot) => ({ date, key: date.toString(), slot })),
        firstSlot: 0,
      }),
    [byDay, days]
  );
  const request = useAtomValue(commandBarItemOpenRequestAtom);
  // An event without a bar has its editor in its day's full list.
  const isBarless =
    request?.target === "calendar" &&
    bars.some(
      (bar) =>
        bar.lane >= MAX_ALL_DAY_LANES &&
        eventKey(bar.item.source) === request.itemKey
    );

  return (
    <div className="border-border bg-background/80 relative border-t">
      {/* The day columns' lines, behind bars that cross them. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex">
        {days.map((day) => (
          <AllDayTarget date={day} key={day.toString()} />
        ))}
      </div>
      <div
        className="relative grid min-h-7 gap-y-1 py-1"
        style={{
          gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        }}
      >
        {bars.map((bar) =>
          bar.lane < MAX_ALL_DAY_LANES ? (
            <div
              className="min-w-0"
              data-item={eventKey(bar.item.source)}
              key={`${eventKey(bar.item.source)}-${bar.slot}`}
              // Same edges as the timed blocks below (blockStyle),
              // except where the event goes on past the days shown.
              style={{
                gridColumn: `${bar.slot + 1} / span ${bar.days}`,
                gridRow: bar.lane + 1,
                paddingLeft: bar.continuesBefore ? 0 : 1,
                paddingRight: bar.continuesAfter ? 0 : COLUMN_FREE_STRIP + 1,
              }}
            >
              <AllDayEventChip
                continuesAfter={bar.continuesAfter}
                continuesBefore={bar.continuesBefore}
                item={bar.item}
                timeZone={timeZone}
              />
            </div>
          ) : null
        )}
        {days.map((day, slot) => {
          const count = hidden[slot] ?? 0;
          return count > 0 ? (
            <div
              className="min-w-0 pl-px"
              key={`${day.toString()}-more`}
              style={{ gridColumn: slot + 1, gridRow: MAX_ALL_DAY_LANES + 1 }}
            >
              <AllDayOverflow
                count={count}
                day={day}
                isRequested={
                  isBarless && request?.date?.toString() === day.toString()
                }
                items={byDay.get(day.toString()) ?? []}
                timeZone={timeZone}
              />
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}

function AllDayTarget({ date }: { date: Temporal.PlainDate }) {
  const { isOver, setNodeRef } = useDroppable({
    id: `all-day-${date}`,
    data: { type: "all-day" },
  });
  return (
    <div
      className={cn(
        "border-border flex-1 border-r last:border-r-0",
        isOver && "bg-primary/15 ring-primary/60 ring-2 ring-inset"
      )}
      ref={setNodeRef}
    />
  );
}

/** "+N more" for a day's all-day row: opens the day's full list. */
function AllDayOverflow({
  count,
  day,
  isRequested,
  items,
  timeZone,
}: {
  /** How many of the day's events have no bar. */
  count: number;
  day: Temporal.PlainDate;
  /** The command bar asks for the editor of an event in the list. */
  isRequested: boolean;
  items: AllDayGoogleEvent[];
  timeZone: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover onOpenChange={setOpen} open={open || isRequested}>
      <PopoverTrigger asChild>
        <button
          className="text-muted-foreground hover:bg-muted hover:text-foreground rounded-sm px-1 text-[11px]"
          type="button"
        >
          +{count} more
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 gap-1.5 p-2"
        onOpenAutoFocus={(event) => {
          if (isRequested) {
            // The focus goes to the editor. That waits for the next frame, when
            // its row has its place: it looks for room around it as it opens.
            event.preventDefault();
            requestAnimationFrame(() => setOpen(true));
          }
        }}
      >
        <p className="text-muted-foreground px-1 text-xs font-medium">
          {day.toLocaleString(undefined, {
            day: "numeric",
            month: "long",
            weekday: "long",
          })}
        </p>
        {items.map((item) => (
          <DayItemRow
            key={eventKey(item.source)}
            opensPick={isRequested && open}
            row={{ type: "allDay", item }}
            timeZone={timeZone}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}

function AllDayEventChip({
  continuesAfter,
  continuesBefore,
  item: { date, source },
  timeZone,
}: {
  /** The event goes on past the last day shown: its right end is open. */
  continuesAfter: boolean;
  /** The event started before the first day shown: its left end is open. */
  continuesBefore: boolean;
  item: AllDayGoogleEvent;
  timeZone: string;
}) {
  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  const { background } = resolveGoogleEventColors({
    calendarBackgroundColor: source.calendarBackgroundColor,
    calendarForegroundColor: source.calendarForegroundColor,
    colorId: source.event.colorId,
    palette: normalizedPalette?.event,
  });
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );

  // The whole event's dates, not the days drawn, so opening a multi-day
  // event can't save it shorter.
  const endDate = source.event.end.date
    ? Temporal.PlainDate.from(source.event.end.date)
    : date.add({ days: 1 });

  const start = startOfDayZoned(date, timeZone);
  const end = startOfDayZoned(endDate, timeZone);
  const { accountId, calendarId, event } = source;
  const key = googleItemKey(accountId, calendarId, event.id);
  const moving = useIsItemMoving(key);
  const { setNodeRef, listeners, attributes } = useDraggable({
    id: `bar-${key}`,
    disabled: readOnlyReason !== null,
    data: {
      type: "google-event",
      accountId,
      calendarId,
      event,
      start,
      end,
    } satisfies DragData,
  });
  return (
    <EventEditPopover
      accountId={source.accountId}
      calendarId={source.calendarId}
      end={zonedDateTimeToDate(end)}
      event={source.event}
      readOnly={readOnlyReason !== null}
      readOnlyReason={readOnlyReason}
      requestKey={eventKey(source)}
      start={zonedDateTimeToDate(start)}
    >
      <button
        ref={setNodeRef}
        {...ownPresses(listeners)}
        aria-describedby={attributes["aria-describedby"]}
        className={cn(
          moving && "opacity-0",
          !readOnlyReason && "cursor-grab",
          "event-surface block w-full max-w-full truncate rounded-[4px] py-0.5 pr-1.5 pl-2 text-left text-[11px] leading-4 font-medium",
          continuesBefore && "rounded-l-none",
          continuesAfter && "rounded-r-none"
        )}
        // Inline, over event-surface's own border and start bar: an open
        // end has neither.
        style={{
          ...eventColor(background),
          ...(continuesBefore && { borderLeftWidth: 0, boxShadow: "none" }),
          ...(continuesAfter && { borderRightWidth: 0 }),
        }}
        type="button"
      >
        {source.event.summary || "(No title)"}
      </button>
    </EventEditPopover>
  );
}
