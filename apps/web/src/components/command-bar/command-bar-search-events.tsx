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
import { COMING_DAYS, comingRows } from "@kompose/state/event-search";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  EventListRow,
  editorTimes,
} from "@/components/calendar/event-list-row";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import type { CommandBarPick } from "@/state/command-bar";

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
      const group = groups.at(-1);
      if (!group) {
        throw new Error("Expected a day heading before the first event.");
      }
      group.events.push(row);
    }
  }
  return groups;
}

/** Search events in the command bar. See documents/command-bar.md. */
export function CommandBarSearchEvents({
  onPick,
  search,
}: {
  onPick: (pick: CommandBarPick) => void;
  search: string;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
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
            <>
              {group.isFirstEarlier && (
                <span className="text-foreground mb-1 block">Earlier</span>
              )}
              {formatDayLabel(group.day, today)}
            </>
          }
          key={group.key}
        >
          {group.events.map((row) => (
            <CommandItem
              key={row.key}
              onSelect={() => {
                const { accessRole, accountId, calendarId, event } =
                  row.item.source;
                onPick({
                  event: {
                    accountId,
                    calendarId,
                    event,
                    readOnlyReason: calendarEventEditBlockReason(
                      event,
                      accessRole
                    ),
                    ...editorTimes(row, timeZone),
                  },
                });
              }}
              value={row.key}
            >
              <EventListRow row={row} search={query} />
            </CommandItem>
          ))}
        </CommandGroup>
      ))}
    </>
  );
}
