import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type {
  CalendarWithSource,
  GoogleEventWithSource,
} from "@kompose/state/atoms/google-data";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";
import { matchParts } from "@/lib/match-parts";
import type { ByDay, DayItem } from "./day-items";
import { dayItemsInOrder, eventKey, googleEventsByDay } from "./day-items";

type FoundEvent = Extract<DayItem, { type: "allDay" | "event" }>;

/** A row of the search results. */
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

/** How much of a text before the match a row shows. */
const LEAD_CHARACTERS = 24;

/**
 * `text` from just before where `query` is first found in it, as one line,
 * so the match is in sight in a row that cuts the line at its end; null
 * when it isn't found.
 */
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

/**
 * What a found event's row shows besides its title, so that what was typed
 * is seen in it: its place, when the title doesn't have it, or else its
 * notes, each from a few words before the match.
 */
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

/** Whether the event starts on `day`, not only runs through it. */
function startsOn({ item, type }: FoundEvent, day: Temporal.PlainDate) {
  return (type === "allDay" ? item.date : item.start.toPlainDate()).equals(day);
}

/** Whether the event was over before `today` began. */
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

/**
 * The found events as rows: each under the heading of the day it starts on,
 * the ones still to come or under way first, soonest first, then "Earlier"
 * and the ones that are over, the latest first.
 */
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
