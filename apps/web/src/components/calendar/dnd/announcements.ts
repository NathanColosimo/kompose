import type { Active, Announcements, Over } from "@dnd-kit/core";
import type { Temporal } from "temporal-polyfill";
import { formatPlainDate } from "@/lib/temporal-utils";
import type { DragData } from "./types";

function titleOf({ data }: Active) {
  const dragged = data.current as DragData | undefined;
  // dnd-kit hands out {} once the dragged item has left the page, as when a
  // key turns the days in mid-drag.
  if (!dragged?.type) {
    return;
  }
  return (
    ("task" in dragged ? dragged.task.title : dragged.event.summary) ||
    "(No title)"
  );
}

function titleAndDay({ active, over }: { active: Active; over?: Over | null }) {
  const title = titleOf(active);
  const day: Temporal.PlainDate | undefined = over?.data.current?.date;
  return title && day
    ? `${title}, ${formatPlainDate(day, { day: "numeric", month: "long", weekday: "long" })}`
    : title;
}

/**
 * "Standup, Friday, December 25": what a screen reader says during a drag. A
 * drop is silent, as in a list (`sortAnnouncements`).
 */
export const calendarAnnouncements: Announcements = {
  onDragCancel: ({ active }) => {
    const title = titleOf(active);
    return title && `${title}, not moved`;
  },
  onDragEnd: () => undefined,
  onDragOver: titleAndDay,
  onDragStart: titleAndDay,
};
