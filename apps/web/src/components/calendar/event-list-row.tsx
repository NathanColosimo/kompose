"use client";

import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { DayItem } from "@kompose/state/day-items";
import { foundBy } from "@kompose/state/event-search";
import {
  formatDayLabel,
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
 * it), the time, then the title with a line of details under it.
 */
export function ListRowBody({
  bar,
  details,
  struck = false,
  time,
  title,
}: {
  /** The colour bar's style (eventColor); none leaves its column empty. */
  bar?: CSSProperties;
  details?: ReactNode;
  struck?: boolean;
  /** Left out where the row says when after its title. */
  time?: string;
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
      {time ? (
        <span className="text-muted-foreground w-28 shrink-0 text-xs tabular-nums">
          {time}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate",
            struck && "text-muted-foreground line-through"
          )}
        >
          {title}
        </span>
        {details ? (
          <span className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs">
            {details}
          </span>
        ) : null}
      </span>
    </>
  );
}

/** "Tomorrow, 8:30 AM", or the day alone if all day. */
function startText({ item, type }: EventListItem, today: Temporal.PlainDate) {
  return type === "event"
    ? `${formatDayLabel(item.start.toPlainDate(), today)}, ${formatTime(item.start)}`
    : formatDayLabel(item.date, today);
}

/**
 * An event as a line of a list: its calendar's colour, its time, its title
 * and its place, or with `search`, what it was found by. A list without day
 * headings passes `today`, and the line ends with its day and start.
 */
export function EventListRow({
  row,
  search = "",
  today,
}: {
  row: EventListItem;
  search?: string;
  today?: Temporal.PlainDate;
}) {
  const { item, type } = row;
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

  const times =
    type === "event" ? formatTimeRange(item.start, item.end) : "All day";

  return (
    <>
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
        time={today ? undefined : times}
        title={<MatchText search={search} text={eventTitle(event)} />}
      />
      {today ? (
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
          {startText(row, today)}
        </span>
      ) : null}
    </>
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
