"use client";

import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { DayItem } from "@kompose/state/day-items";
import { foundBy } from "@kompose/state/event-search";
import {
  formatTimeRange,
  startOfDayZoned,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { MapPin, TextAlignStart } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Temporal } from "temporal-polyfill";
import { MatchText } from "@/components/match-text";
import { formatTime, zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { eventColor } from "./events/block-content";

export type EventListItem = Extract<DayItem, { type: "allDay" | "event" }>;

/**
 * A line of a calendar list (search results, the agenda): a mark column
 * (a colour bar, or room for a task's checkbox, which the row lays over
 * it), the time if it has one, then the title with its details beside it,
 * or under it in a narrow list.
 */
export function ListRowBody({
  bar,
  details,
  struck = false,
  times,
  title,
}: {
  /** The colour bar's style (eventColor); none leaves its column empty. */
  bar?: CSSProperties;
  details?: ReactNode;
  struck?: boolean;
  times: { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime } | null;
  title: ReactNode;
}) {
  return (
    <>
      <span
        aria-hidden
        className="flex w-4 shrink-0 justify-center self-stretch"
      >
        {bar ? (
          <span className="w-1 rounded-full bg-(--event)" style={bar} />
        ) : null}
      </span>
      {times ? (
        <span className="text-muted-foreground w-14 shrink-0 text-xs tabular-nums md:w-28">
          <span className="md:hidden">{formatTime(times.start)}</span>
          <span className="max-md:hidden">
            {formatTimeRange(times.start, times.end)}
          </span>
        </span>
      ) : null}
      <span className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-6">
        <span
          className={cn(
            "block min-w-0 truncate @2xl:flex-1",
            struck && "text-muted-foreground line-through"
          )}
        >
          {title}
        </span>
        {details ? (
          <span className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs @2xl:max-w-[45%] @2xl:shrink-0">
            {details}
          </span>
        ) : null}
      </span>
    </>
  );
}

/**
 * An event as a line of a list: its calendar's colour, its time, its title
 * and its place, or with `search`, what it was found by.
 */
export function EventListRow({
  row: { item, type },
  search = "",
}: {
  row: EventListItem;
  search?: string;
}) {
  const { event } = item.source;
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(item.source.accountId)
  );
  const { background } = resolveGoogleEventColors({
    calendarBackgroundColor: item.source.calendarBackgroundColor,
    calendarForegroundColor: item.source.calendarForegroundColor,
    colorId: event.colorId,
    palette: palette?.event,
  });
  const found = search ? foundBy(event, search) : null;
  const place = found ? found.place : event.location?.trim();
  const notes = found?.notes;

  return (
    <ListRowBody
      bar={eventColor(background)}
      details={
        place || notes ? (
          <>
            {place ? <MapPin aria-hidden className="size-3" /> : null}
            {notes ? <TextAlignStart aria-hidden className="size-3" /> : null}
            <span className="truncate">
              <MatchText search={search} text={place || notes || ""} />
            </span>
          </>
        ) : null
      }
      struck={eventReply(event) === "declined"}
      times={type === "event" ? item : null}
      title={<MatchText search={search} text={eventTitle(event)} />}
    />
  );
}

/** Where the editor opens a listed event: its own times, or its days if all day. */
export function editorTimes(row: EventListItem, timeZone: string) {
  if (row.type === "event") {
    return {
      end: zonedDateTimeToDate(row.item.end),
      start: zonedDateTimeToDate(row.item.start),
    };
  }
  const { event } = row.item.source;
  const endDate = event.end.date
    ? Temporal.PlainDate.from(event.end.date)
    : row.item.date.add({ days: 1 });
  return {
    end: zonedDateTimeToDate(startOfDayZoned(endDate, timeZone)),
    start: zonedDateTimeToDate(startOfDayZoned(row.item.date, timeZone)),
  };
}
