import { bestFirst, missingWords } from "@kompose/api/lib/text-search";
import { plainNotes, searchedTexts } from "@kompose/google-cal/event-notes";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "./atoms/google-data";
import type { ByDay, DayItem, ItemsByDay } from "./day-items";
import { dayItemsInOrder, eventKey, googleEventsByDay } from "./day-items";
import { lineWith } from "./match-parts";
import { startOfDayZoned } from "./temporal-utils";

type FoundEvent = Extract<DayItem, { type: "allDay" | "event" }>;

export type SearchRow = {
  key: string;
} /** The heading of the events that start on `day`. */ & (
  | { day: Temporal.PlainDate; type: "day" }
  /** Over the events that ended before today. */
  | { type: "earlier" }
  | FoundEvent
);

export type EventRow = Extract<SearchRow, FoundEvent>;

const NO_ITEMS: ByDay<never> = new Map();

export function foundBy(
  event: Pick<GoogleEvent, "description" | "location" | "summary">,
  query: string
): { notes: string | null; place: string | null } {
  const missing = missingWords([event.summary], query);
  const place = lineWith(event.location, missing);
  return {
    notes: place ? null : lineWith(plainNotes(event), missing),
    place,
  };
}

/**
 * The events whose title, place and notes have `query`, the best match first.
 * A repeating event is found once, at the first of its times in `rows`.
 */
export function eventsFound(rows: SearchRow[], query: string): EventRow[] {
  const events = rows.filter(
    (row): row is EventRow => row.type !== "day" && row.type !== "earlier"
  );
  const found = new Set<string>();
  return bestFirst(events, query, ({ item }) =>
    searchedTexts(item.source.event)
  ).filter(({ item }) => {
    const { calendarId, event } = item.source;
    const key = `${calendarId}-${event.recurringEventId ?? event.id}`;
    return !found.has(key) && found.add(key);
  });
}

/** The events with `query` among a search's and those in `rows`, each once. */
export function matchesOf(
  events: GoogleEventWithSource[],
  rows: SearchRow[],
  query: string
): GoogleEventWithSource[] {
  const loaded = rows.flatMap((row) =>
    "item" in row ? [row.item.source] : []
  );
  return [
    ...new Map(
      [...events, ...loaded].map((source) => [eventKey(source), source])
    ).values(),
  ].filter(({ event }) => !missingWords(searchedTexts(event), query));
}

function startsOn({ item, type }: FoundEvent, day: Temporal.PlainDate) {
  return (type === "allDay" ? item.date : item.start.toPlainDate()).equals(day);
}

function isOver(
  { item, type }: FoundEvent,
  today: Temporal.PlainDate,
  timeZone: string
): boolean {
  if (type === "allDay") {
    // An all-day event's end date is the day after its last.
    const end = item.source.event.end.date
      ? Temporal.PlainDate.from(item.source.event.end.date)
      : item.date.add({ days: 1 });
    return Temporal.PlainDate.compare(end, today) <= 0;
  }
  return (
    Temporal.ZonedDateTime.compare(
      item.end,
      startOfDayZoned(today, timeZone)
    ) <= 0
  );
}

export function searchRows({
  calendars,
  events,
  timeZone,
  today,
}: {
  calendars: CalendarWithSource[];
  events: GoogleEventWithSource[];
  timeZone: string;
  today: Temporal.PlainDate;
}): SearchRow[] {
  const byDay = googleEventsByDay(events, calendars, timeZone);
  const items = {
    ...byDay,
    allDayTasks: NO_ITEMS,
    tasks: NO_ITEMS,
    workouts: NO_ITEMS,
  };
  const dayKeys = [
    ...new Set([...byDay.allDay.keys(), ...byDay.timed.keys()]),
  ].sort();

  const coming: SearchRow[] = [];
  const earlier: SearchRow[][] = [];
  for (const dayKey of dayKeys) {
    const day = Temporal.PlainDate.from(dayKey);
    const found = dayItemsInOrder(dayKey, items).filter(
      (row): row is FoundEvent => row.type === "allDay" || row.type === "event"
    );
    const started = found.filter((row) => startsOn(row, day));
    const over = started.filter((row) => isOver(row, today, timeZone));
    const rest = started.filter((row) => !over.includes(row));
    const keyed = (rows: FoundEvent[]) =>
      rows.map((row) => ({ ...row, key: eventKey(row.item.source) }));
    if (rest.length > 0) {
      coming.push(
        { day, key: `coming-${dayKey}`, type: "day" },
        ...keyed(rest)
      );
    }
    if (over.length > 0) {
      earlier.push([
        { day, key: `earlier-${dayKey}`, type: "day" },
        ...keyed(over),
      ]);
    }
  }
  return earlier.length > 0
    ? [
        ...coming,
        { key: "earlier", type: "earlier" },
        ...earlier.reverse().flat(),
      ]
    : coming;
}

export const RECENT_DAYS = 7;

/**
 * What was on today or in the seven days before, the latest day first. An
 * event over several days comes with each of them: `eventsFound` keeps one.
 */
export function recentRows(
  byDay: Pick<ItemsByDay, "allDay" | "timed">,
  today: Temporal.PlainDate
): EventRow[] {
  const items = {
    ...byDay,
    allDayTasks: NO_ITEMS,
    tasks: NO_ITEMS,
    workouts: NO_ITEMS,
  };
  const rows: EventRow[] = [];
  for (let ago = 0; ago <= RECENT_DAYS; ago += 1) {
    const day = today.subtract({ days: ago });
    for (const row of dayItemsInOrder(day.toString(), items)) {
      if (row.type === "allDay" || row.type === "event") {
        rows.push({ ...row, key: eventKey(row.item.source) });
      }
    }
  }
  return rows;
}

const COMING_DAYS = 14;

/**
 * Today lists what is still to come or under way, also what began on an
 * earlier day; a later day lists what starts on it.
 */
export function comingRows({
  allDay,
  now,
  timed,
  today,
}: Pick<ItemsByDay, "allDay" | "timed"> & {
  now: Temporal.ZonedDateTime;
  today: Temporal.PlainDate;
}): SearchRow[] {
  const items = {
    allDay,
    allDayTasks: NO_ITEMS,
    tasks: NO_ITEMS,
    timed,
    workouts: NO_ITEMS,
  };
  const rows: SearchRow[] = [];
  for (let offset = 0; offset < COMING_DAYS; offset += 1) {
    const day = today.add({ days: offset });
    const dayKey = day.toString();
    const shown = dayItemsInOrder(dayKey, items).filter(
      (row): row is FoundEvent => {
        if (row.type === "event") {
          return offset === 0
            ? Temporal.ZonedDateTime.compare(row.item.end, now) > 0
            : startsOn(row, day);
        }
        return row.type === "allDay" && (offset === 0 || startsOn(row, day));
      }
    );
    if (shown.length > 0) {
      rows.push(
        { day, key: `coming-${dayKey}`, type: "day" },
        ...shown.map((row) => ({ ...row, key: eventKey(row.item.source) }))
      );
    }
  }
  return rows;
}
