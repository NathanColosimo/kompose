"use client";

import {
  normalizedGoogleColorsAtomFamily,
  resolveGoogleEventColors,
} from "@kompose/state/atoms/google-colors";
import type { DayItem } from "@kompose/state/day-items";
import { foundBy } from "@kompose/state/event-search";
import { eventReply } from "@kompose/state/google-event-guests";
import { eventTitle } from "@kompose/state/google-event-title";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { MapPin, TextAlignStart } from "lucide-react";
import { MatchText } from "@/components/match-text";
import { cn } from "@/lib/utils";
import { eventColor } from "./events/block-content";

export type EventListItem = Extract<DayItem, { type: "allDay" | "event" }>;

/**
 * An event as a line of a list (search results, the agenda): its calendar's
 * colour, its time, its title and its place, or with `search`, what it was
 * found by.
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
    <>
      <span
        aria-hidden
        className="w-1 shrink-0 self-stretch rounded-full bg-(--event)"
        style={eventColor(background)}
      />
      <span className="text-muted-foreground w-28 shrink-0 text-xs tabular-nums">
        {type === "event" ? formatTimeRange(item.start, item.end) : "All day"}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate",
            eventReply(event) === "declined" && "line-through"
          )}
        >
          <MatchText search={search} text={eventTitle(event)} />
        </span>
        {place || notes ? (
          <span className="text-muted-foreground flex items-center gap-1 text-xs">
            {place ? <MapPin aria-hidden className="size-3" /> : null}
            {notes ? <TextAlignStart aria-hidden className="size-3" /> : null}
            <span className="truncate">
              <MatchText search={search} text={place || notes || ""} />
            </span>
          </span>
        ) : null}
      </span>
    </>
  );
}
