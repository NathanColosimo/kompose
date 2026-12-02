import { titleWithout } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Label } from "@kompose/task-parser/spans";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";

/** What an event has a field for, of all the model reads: start and length. */
const READ_FIELDS: Label[] = ["S", "M"];

/**
 * A new event's draft with what the model read in its typed title, and the
 * title that leaves: "Lunch with Ana Friday 1pm 45m" is "Lunch with Ana" on
 * Friday from 1:00 to 1:45. What wasn't read stays as `initial` has it, the
 * length included. `text` is the title as typed, when `read` is of it.
 *
 * A reading that leaves no title isn't one, and `title` is null: "Lunch"
 * alone is the title, not noon.
 */
export function readEventTitle(
  initial: EventDraft,
  read: ParsedTask | null,
  text?: string
): { draft: EventDraft; title: string | null } {
  const title = read ? titleWithout(read.spans, READ_FIELDS, text) : "";
  if (!(read && title && initial.startTime && initial.endTime)) {
    return { draft: initial, title: null };
  }
  const minutes =
    read.durationMinutes ??
    initial.startDate
      .toPlainDateTime(initial.startTime)
      .until(initial.endDate.toPlainDateTime(initial.endTime))
      .total("minutes");
  const start = (read.startDate ?? initial.startDate).toPlainDateTime(
    read.startTime ?? initial.startTime
  );
  const end = start.add({ minutes });
  return {
    draft: {
      ...initial,
      endDate: end.toPlainDate(),
      endTime: end.toPlainTime(),
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
    title,
  };
}
