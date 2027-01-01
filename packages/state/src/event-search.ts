import { missingWords } from "@kompose/api/lib/text-search";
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

const NO_ITEMS: ByDay<never> = new Map();

function eventItems(events: Pick<ItemsByDay, "allDay" | "timed">): ItemsByDay {
  return {
    ...events,
    allDayTasks: NO_ITEMS,
    tasks: NO_ITEMS,
    workouts: NO_ITEMS,
  };
}

function daySection(
  day: Temporal.PlainDate,
  period: "coming" | "earlier",
  events: FoundEvent[]
): SearchRow[] {
  return [
    { day, key: `${period}-${day}`, type: "day" },
    ...events.map((row) => ({ ...row, key: eventKey(row.item.source) })),
  ];
}

export function foundBy(
  event: Pick<GoogleEvent, "description" | "location" | "summary">,
  query: string
): { notes: string | null; place: string | null } {
  const missing = missingWords([event.summary], query);
  const place = lineWith(event.location, missing);
  return {
    notes: place ? null : lineWith(event.description, missing),
    place,
  };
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
    return Temporal.PlainDate.compare(item.end, today) <= 0;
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
  const items = eventItems(googleEventsByDay(events, calendars, timeZone));
  const dayKeys = [
    ...new Set([...items.allDay.keys(), ...items.timed.keys()]),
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
    if (rest.length > 0) {
      coming.push(...daySection(day, "coming", rest));
    }
    if (over.length > 0) {
      earlier.push(daySection(day, "earlier", over));
    }
  }
  return earlier.length > 0
    ? [
        ...coming,
        { key: "earlier", type: "earlier" },
        ...earlier.toReversed().flat(),
      ]
    : coming;
}

export const COMING_DAYS = 14;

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
  const items = eventItems({ allDay, timed });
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
      rows.push(...daySection(day, "coming", shown));
    }
  }
  return rows;
}
