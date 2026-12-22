import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "./atoms/google-data";
import type { ByDay, DayItem, ItemsByDay } from "./day-items";
import { dayItemsInOrder, eventKey, googleEventsByDay } from "./day-items";
import { fold, lineWith } from "./match-parts";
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

/** Not "<sam@example.com>" or "<https://…>", which plain notes have. */
const HTML_TAG_PATTERN = /<\/?[a-z][a-z\d]*(?:\s[^>]*)?\/?>/giu;
const HTML_ENTITY_PATTERN = /&(?:#39|amp|gt|lt|nbsp|quot);/gu;
const HTML_ENTITIES: Record<string, string> = {
  "&#39;": "'",
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&nbsp;": " ",
  "&quot;": '"',
};

/** Google keeps notes that have a link or a list as HTML. */
const plainNotes = ({ description }: Pick<GoogleEvent, "description">) =>
  description
    ?.replace(HTML_TAG_PATTERN, " ")
    .replace(HTML_ENTITY_PATTERN, (entity) => HTML_ENTITIES[entity] ?? entity);

export function foundBy(
  event: Pick<GoogleEvent, "description" | "location" | "summary">,
  query: string
): { notes: string | null; place: string | null } {
  if (lineWith(event.summary, query)) {
    return { notes: null, place: null };
  }
  const place = lineWith(event.location, query);
  return {
    notes: place ? null : lineWith(plainNotes(event), query),
    place,
  };
}

/**
 * The events with `query` in their title, place or notes. A repeating event
 * is found once, at the first of its times in `rows`.
 */
export function eventsFound(rows: SearchRow[], query: string): EventRow[] {
  const wanted = fold(query);
  const found = new Set<string>();
  return rows.filter((row): row is EventRow => {
    if (row.type === "day" || row.type === "earlier") {
      return false;
    }
    const { calendarId, event } = row.item.source;
    const key = `${calendarId}-${event.recurringEventId ?? event.id}`;
    const texts = [event.summary, event.location, plainNotes(event)];
    if (
      found.has(key) ||
      !texts.some((text) => fold(text ?? "").includes(wanted))
    ) {
      return false;
    }
    found.add(key);
    return true;
  });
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
