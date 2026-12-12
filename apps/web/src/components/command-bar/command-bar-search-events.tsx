import {
  monthWindows,
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type {
  AllDayGoogleEvent,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import { googleEventsByDay } from "@kompose/state/day-items";
import { COMING_DAYS, comingRows, foundBy } from "@kompose/state/event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { matchParts } from "@kompose/state/match-parts";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useEventSearch } from "@kompose/state/use-event-search";
import { useAtomValue } from "jotai";
import { useRef } from "react";
import { useEventColor } from "@/components/calendar/events/calendar-event-popover";
import { CommandItem } from "@/components/ui/command";

export interface SelectedEvent {
  anchor: HTMLElement;
  item: AllDayGoogleEvent | PositionedGoogleEvent;
}

function highlight(text: string, query: string) {
  return matchParts(text, query).map((part, index) =>
    part.isMatch ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: Text fragments have no state and can repeat.
      <mark className="bg-primary/15 text-foreground font-medium" key={index}>
        {part.text}
      </mark>
    ) : (
      part.text
    )
  );
}

function Result({
  item,
  query,
  onSelect,
  value,
}: {
  item: SelectedEvent["item"];
  query: string;
  onSelect?: (selected: SelectedEvent) => void;
  value: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const { event } = item.source;
  const color = useEventColor(item.source);
  const { notes, place } = foundBy(event, query);
  const detail = notes ?? place;
  return (
    <CommandItem
      disabled={!onSelect}
      onSelect={() => {
        if (row.current && onSelect) {
          onSelect({ item, anchor: row.current });
        }
      }}
      ref={row}
      value={value}
    >
      <span
        className="bg-muted-foreground size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {highlight(event.summary || "(No title)", query)}
        </span>
        {detail ? (
          <span className="text-muted-foreground block truncate text-xs">
            {highlight(detail, query)}
          </span>
        ) : null}
      </span>
      <span className="text-muted-foreground text-xs tabular-nums">
        {"date" in item ? "All day" : formatTimeRange(item.start, item.end)}
      </span>
    </CommandItem>
  );
}

export function CommandBarSearchEvents({
  search,
  onSelect,
}: {
  search: string;
  onSelect: (selected: SelectedEvent) => void;
}) {
  const query = search.trim();
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const zone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const loadingCalendars = useAtomValue(googleCalendarsLoadingAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const upcoming = useGoogleEvents({
    visibleCalendars,
    windows: query
      ? []
      : monthWindows(today, today.add({ days: COMING_DAYS - 1 }), zone),
  });
  const found = useEventSearch(query, today);
  const rows = query
    ? found.rows
    : comingRows({
        ...googleEventsByDay(upcoming.events, calendars, zone),
        now,
        today,
      });
  const error = query ? found.error : upcoming.isError;
  const loading =
    loadingCalendars || (query ? found.isSearching : upcoming.isLoading);
  return (
    <>
      {error ? (
        <p className="text-destructive p-3 text-sm" role="alert">
          Some calendars couldn’t be searched.
        </p>
      ) : null}
      {loading && !rows.length ? (
        <p className="text-muted-foreground p-3 text-sm" role="status">
          Searching…
        </p>
      ) : null}
      {loading || error || rows.length ? null : (
        <p className="text-muted-foreground p-4 text-center text-sm">
          {query ? "No matching events." : "No events in the next 14 days."}
        </p>
      )}
      {rows.map((row) => {
        if (row.type === "earlier") {
          return (
            <h2 className="px-3 pt-3 font-medium" key={row.key}>
              Earlier
            </h2>
          );
        }
        if (row.type === "day") {
          return (
            <h3
              className="text-muted-foreground px-3 py-1.5 text-sm font-medium"
              key={row.key}
            >
              {row.day.toLocaleString(undefined, { dateStyle: "full" })}
            </h3>
          );
        }
        return (
          <Result
            item={row.item}
            key={row.key}
            onSelect={loading ? undefined : onSelect}
            query={query}
            value={row.key}
          />
        );
      })}
    </>
  );
}
