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
import type { SearchRow } from "@kompose/state/event-search";
import { comingRows } from "@kompose/state/event-search";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { KeyboardEvent, ReactNode } from "react";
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

/** The coming days an empty search lists, from today, as on the phone. */
const COMING_DAYS = 14;

/**
 * With nothing typed, what is coming in the next two weeks from real today,
 * whatever the calendar shows; their months are the grid's own queries.
 */
function useComingRows(today: Temporal.PlainDate) {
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
    events: Extract<SearchRow, { type: "allDay" | "event" }>[];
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

/**
 * The editor is rendered from its row, so its keys would reach the command
 * list and move the selection or pick a row. Those that save and delete are
 * heard on the document, so they aren't stopped on the way there. Escape has
 * closed the editor by then.
 */
function keepFromList(event: KeyboardEvent) {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    // The list picks a row on any Enter that isn't prevented.
    event.preventDefault();
  } else if (event.key !== "Backspace" && event.key !== "Delete") {
    event.stopPropagation();
  }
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
  /** Gives the search field its focus back. */
  onEditorClosed: () => void;
  search: string;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const query = search.trim();
  const found = useEventSearch(query, today);
  const coming = useComingRows(today);
  const [openKey, setOpenKey] = useState<string | null>(null);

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
          {group.events.map((row) => {
            const { source } = row.item;
            const readOnlyReason = calendarEventEditBlockReason(
              source.event,
              source.accessRole
            );
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: stops keys from the editor, not a control
              // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above
              <div className="contents" key={row.key} onKeyDown={keepFromList}>
                <EventEditPopover
                  accountId={source.accountId}
                  calendarId={source.calendarId}
                  event={source.event}
                  onOpenChange={(open) => {
                    setOpenKey(open ? row.key : null);
                    if (!open) {
                      onEditorClosed();
                    }
                  }}
                  open={openKey === row.key}
                  readOnly={readOnlyReason !== null}
                  readOnlyReason={readOnlyReason}
                  {...editorTimes(row, timeZone)}
                >
                  <CommandItem
                    onSelect={() => setOpenKey(row.key)}
                    value={row.key}
                  >
                    <EventListRow row={row} search={query} />
                  </CommandItem>
                </EventEditPopover>
              </div>
            );
          })}
        </CommandGroup>
      ))}
    </>
  );
}
