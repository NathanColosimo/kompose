import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "@kompose/state/atoms/google-data";
import type { ByDay, DayItem, ItemsByDay } from "@kompose/state/day-items";
import {
  dayItemsInOrder,
  eventKey,
  googleEventsByDay,
} from "@kompose/state/day-items";
import { matchParts } from "@kompose/state/match-parts";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";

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

const SPACES = /\s+/gu;
/** What is left of a word cut in two, at the start of a text. */
const CUT_WORD = /^\S*\s/u;

const LEAD_CHARACTERS = 24;

/** `text` as one line from just before the match, so a row that cuts the line's end shows it. */
function lineWith(text: string | undefined, query: string): string | null {
  const line = (text ?? "").replace(SPACES, " ").trim();
  const [first, second] = matchParts(line, query);
  if (first?.isMatch) {
    return line;
  }
  if (!(first && second)) {
    return null;
  }
  const before = first.text;
  if (before.length <= LEAD_CHARACTERS) {
    return line;
  }
  // From a whole word on.
  const lead = before.slice(-LEAD_CHARACTERS).replace(CUT_WORD, "");
  return `…${lead}${line.slice(before.length)}`;
}

export function foundBy(
  event: Pick<GoogleEvent, "description" | "location" | "summary">,
  query: string
): { notes: string | null; place: string | null } {
  if (lineWith(event.summary, query)) {
    return { notes: null, place: null };
  }
  const place = lineWith(event.location, query);
  return {
    notes: place ? null : lineWith(event.description, query),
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
