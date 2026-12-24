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
import { comingRows } from "@kompose/state/event-search";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { createCommandBarItemOpenRequest } from "@kompose/state/task-search-routing";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue, useStore } from "jotai";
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
import { selectInMainWindow } from "./command-bar-search-tasks";

/** The coming days an empty search lists, from today, as on the phone. */
const COMING_DAYS = 14;

/**
 * With nothing typed, what is coming in the next two weeks from real today,
 * whatever the calendar shows; their months are the grid's own queries.
 */
export function useComingRows(today: Temporal.PlainDate) {
  const timeZone = useAtomValue(timezoneAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const windows = useMemo(
    () => monthWindows(today, today.add({ days: COMING_DAYS - 1 }), timeZone),
    [timeZone, today]
  );
  const { events, isLoading } = useGoogleEvents({ visibleCalendars, windows });
  const rows = useMemo(() => {
    const { allDay, timed } = googleEventsByDay(events, calendars, timeZone);
    return comingRows({ allDay, now, timed, today });
  }, [calendars, events, now, timeZone, today]);
  return { isLoading, rows };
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

const startDay = ({ item, type }: EventRow) =>
  type === "event" ? item.start.toPlainDate() : item.date;

/** "Tomorrow, 8:30 AM", or the day alone if all day. */
function startText(row: EventRow, today: Temporal.PlainDate) {
  const day = formatDayLabel(startDay(row), today);
  return row.type === "event" ? `${day}, ${formatTime(row.item.start)}` : day;
}

/**
 * An event the search found. Picking it opens its editor beside the row, or
 * from the desktop popup, in the main window's calendar.
 */
export function EventResult({
  onEditorClosed,
  row,
  search,
  selectionMode,
  today,
}: {
  /** Gives the search field its focus back. */
  onEditorClosed: (key: string) => void;
  row: EventRow;
  search: string;
  selectionMode: "desktop-popup" | "local";
  /** To end the row with its day and start, where no heading says the day. */
  today?: Temporal.PlainDate;
}) {
  const store = useStore();
  const timeZone = useAtomValue(timezoneAtom);
  const [open, setOpen] = useState(false);
  const { source } = row.item;
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );
  const openInMainWindow = () => {
    selectInMainWindow(
      store,
      createCommandBarItemOpenRequest({
        destination: { date: startDay(row), kind: "calendar" },
        itemKey: row.key,
      })
    ).catch((error) => {
      console.warn("Failed to open event from command bar.", error);
    });
  };
  const result = (
    <CommandItem
      onSelect={
        selectionMode === "local" ? () => setOpen(true) : openInMainWindow
      }
      value={row.key}
    >
      <EventListRow row={row} search={search} time={today ? "" : undefined} />
      {today ? (
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
          {startText(row, today)}
        </span>
      ) : null}
    </CommandItem>
  );
  if (selectionMode === "desktop-popup") {
    return result;
  }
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
          // Not while another row's editor is open: it would lose the focus
          // and close. One can be opened while this one saves.
          if (!next && document.querySelectorAll("[data-editor]").length < 2) {
            onEditorClosed(row.key);
          }
        }}
        open={open}
        readOnly={readOnlyReason !== null}
        readOnlyReason={readOnlyReason}
        {...editorTimes(row, timeZone)}
      >
        {result}
      </EventEditPopover>
    </div>
  );
}

/** Search events in the command bar. See documents/command-bar.md. */
export function CommandBarSearchEvents({
  onEditorClosed,
  search,
  selectionMode,
}: {
  onEditorClosed: (key: string) => void;
  search: string;
  selectionMode: "desktop-popup" | "local";
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const query = search.trim();
  const found = useEventSearch(query, today);
  const coming = useComingRows(today);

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
      {query && found.error ? (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched: {errorMessage(found.error)}
        </p>
      ) : null}
      {groups.length === 0 ? <CommandEmpty>{empty}</CommandEmpty> : null}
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
              selectionMode={selectionMode}
            />
          ))}
        </CommandGroup>
      ))}
    </>
  );
}
