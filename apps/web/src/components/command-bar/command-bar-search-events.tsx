"use client";

import {
  monthWindows,
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  googleCalendarsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { googleEventsByDay } from "@kompose/state/day-items";
import { errorMessage } from "@kompose/state/errors";
import type { EventRow, SearchRow } from "@kompose/state/event-search";
import { comingRows, RECENT_DAYS } from "@kompose/state/event-search";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  EventListRow,
  editorTimes,
} from "@/components/calendar/event-list-row";
import { EventEditPopover } from "@/components/calendar/events/event-edit-popover";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { formatTime } from "@/lib/temporal-utils";

/** The coming days an empty search lists, from today, as on the phone. */
const COMING_DAYS = 14;

/**
 * With nothing typed, what is coming in the next two weeks from real today,
 * whatever the calendar shows; their months are the grid's own queries.
 * `byDay` has the last week's events, too.
 */
export function useComingRows(today: Temporal.PlainDate) {
  const timeZone = useAtomValue(timezoneAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const windows = useMemo(
    () =>
      monthWindows(
        today.subtract({ days: RECENT_DAYS }),
        today.add({ days: COMING_DAYS - 1 }),
        timeZone
      ),
    [timeZone, today]
  );
  const { events, isLoading } = useGoogleEvents({ visibleCalendars, windows });
  const byDay = useMemo(
    () => googleEventsByDay(events, calendars, timeZone),
    [calendars, events, timeZone]
  );
  const rows = useMemo(
    () => comingRows({ ...byDay, now, today }),
    [byDay, now, today]
  );
  return { byDay, isLoading, rows };
}

/** The rows of each day under its heading, and "Earlier" above the past days. */
function dayGroups(rows: SearchRow[]) {
  const groups: {
    day: Temporal.PlainDate;
    events: EventRow[];
    isFirstEarlier: boolean;
    key: string;
  }[] = [];
  let earlierNext = false;
  for (const row of rows) {
    if (row.type === "earlier") {
      earlierNext = true;
    } else if (row.type === "day") {
      groups.push({
        day: row.day,
        events: [],
        isFirstEarlier: earlierNext,
        key: row.key,
      });
      earlierNext = false;
    } else {
      groups.at(-1)?.events.push(row);
    }
  }
  return groups;
}

/** "Tomorrow, 8:30 AM", or the day alone if all day. */
function startText({ item, type }: EventRow, today: Temporal.PlainDate) {
  return type === "event"
    ? `${formatDayLabel(item.start.toPlainDate(), today)}, ${formatTime(item.start)}`
    : formatDayLabel(item.date, today);
}

/** An event the search found. Picking it opens its editor beside the row. */
export function EventResult({
  onEditorClosed,
  row,
  search,
  today,
}: {
  /** Gives the search field its focus back. */
  onEditorClosed: (key: string) => void;
  row: EventRow;
  search: string;
  /** To end the row with its day and start, where no heading says the day. */
  today?: Temporal.PlainDate;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const [open, setOpen] = useState(false);
  const { source } = row.item;
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );
  return (
    // The editor is rendered from the row, so its keys would reach the
    // command list's and move its selection or pick a row. Escape has
    // closed the editor by then.
    // biome-ignore lint/a11y/noStaticElementInteractions: stops keys from the editor, not a control
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above
    <div className="contents" onKeyDown={(event) => event.stopPropagation()}>
      <EventEditPopover
        accountId={source.accountId}
        calendarId={source.calendarId}
        event={source.event}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            onEditorClosed(row.key);
          }
        }}
        open={open}
        readOnly={readOnlyReason !== null}
        readOnlyReason={readOnlyReason}
        {...editorTimes(row, timeZone)}
      >
        <CommandItem onSelect={() => setOpen(true)} value={row.key}>
          <EventListRow
            row={row}
            search={search}
            time={today ? "" : undefined}
          />
          {today ? (
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {startText(row, today)}
            </span>
          ) : null}
        </CommandItem>
      </EventEditPopover>
    </div>
  );
}

/**
 * Search events in the command bar. Enter or a click opens the event's
 * editor beside its row, over the results, which are there again when it
 * closes. See documents/command-bar.md.
 */
export function CommandBarSearchEvents({
  onEditorClosed,
  search,
}: {
  onEditorClosed: (key: string) => void;
  search: string;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const query = search.trim();
  const coming = useComingRows(today);
  const found = useEventSearch(query, today, coming.byDay);

  const error = query && found.error;
  const rows = query ? found.rows : coming.rows;
  const groups = useMemo(() => dayGroups(rows), [rows]);

  let empty: ReactNode = "Nothing in the next two weeks.";
  if (query && found.isSearching) {
    empty = "Searching…";
  } else if (query) {
    empty = `No events match “${query}”.`;
  } else if (coming.isLoading) {
    empty = "Loading events…";
  }

  return (
    <>
      {error ? (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched: {errorMessage(error)}
        </p>
      ) : null}
      {groups.length === 0 && !error ? (
        <CommandEmpty>{empty}</CommandEmpty>
      ) : null}
      {groups.map((group) => (
        <CommandGroup
          heading={
            group.isFirstEarlier ? (
              <>
                <span className="text-foreground mb-1 block">Earlier</span>
                {formatDayLabel(group.day, today)}
              </>
            ) : (
              formatDayLabel(group.day, today)
            )
          }
          key={group.key}
        >
          {group.events.map((row) => (
            <EventResult
              key={row.key}
              onEditorClosed={onEditorClosed}
              row={row}
              search={query}
            />
          ))}
        </CommandGroup>
      ))}
      {groups.length > 0 && found.isSearching ? (
        <p className="text-muted-foreground px-5.5 pb-3 text-xs">Searching…</p>
      ) : null}
    </>
  );
}
