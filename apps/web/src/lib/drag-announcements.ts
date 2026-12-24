import type {
  Active,
  Announcements,
  Over,
  UniqueIdentifier,
} from "@dnd-kit/core";
import type { Temporal } from "temporal-polyfill";
import type { DragData } from "@/components/calendar/dnd/types";
import { formatPlainDate } from "@/lib/temporal-utils";

// What a screen reader says while something is dragged. By default dnd-kit
// reads out ids. A drop is silent: its place was said on the way there.

/** "Book flights, 2 of 4", in a list put in order by dragging. */
export function sortAnnouncements(
  items: { id: UniqueIdentifier; name: string }[]
): Announcements {
  const say = (dragged: UniqueIdentifier, place: UniqueIdentifier) =>
    `${items.find(({ id }) => id === dragged)?.name}, ${items.findIndex(({ id }) => id === place) + 1} of ${items.length}`;
  return {
    onDragCancel: ({ active }) => say(active.id, active.id),
    onDragEnd: () => undefined,
    onDragOver: ({ active, over }) => say(active.id, (over ?? active).id),
    onDragStart: ({ active }) => say(active.id, active.id),
  };
}

function nameAndDay({ active, over }: { active: Active; over?: Over | null }) {
  const data = active.data.current as DragData;
  const name =
    ("task" in data ? data.task.title : data.event.summary) || "(No title)";
  const day: Temporal.PlainDate | undefined = over?.data.current?.date;
  return day
    ? `${name}, ${formatPlainDate(day, { day: "numeric", month: "long", weekday: "long" })}`
    : name;
}

/** "Standup, Friday, December 25", on the calendar. */
export const calendarAnnouncements: Announcements = {
  onDragCancel: () => undefined,
  onDragEnd: () => undefined,
  onDragOver: nameAndDay,
  onDragStart: nameAndDay,
};
