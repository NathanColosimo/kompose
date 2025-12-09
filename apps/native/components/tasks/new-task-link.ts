import { Temporal } from "temporal-polyfill";
import type { TaskDraft } from "@/hooks/use-task-editor";

/** What a new task has before anything is typed: its start and its tags. */
export type NewTaskGiven = Pick<
  TaskDraft,
  "startDate" | "startTime" | "tagIds"
>;

const NOTHING: NewTaskGiven = { startDate: null, startTime: null, tagIds: [] };

export function newTaskForList(
  list: string,
  today: Temporal.PlainDate
): NewTaskGiven {
  switch (list) {
    case "inbox":
      return NOTHING;
    case "today":
      return { ...NOTHING, startDate: today };
    case "upcoming":
      return { ...NOTHING, startDate: today.add({ days: 1 }) };
    default:
      return { ...NOTHING, tagIds: [list] };
  }
}

/**
 * Any app can open a `kompose://` link, so a `start` that isn't a moment and
 * a `tag` that isn't one of the user's are left out.
 */
export function newTaskFromLink(
  link: { compose?: string; start?: string; tag?: string },
  now: Temporal.ZonedDateTime,
  tagIds: readonly string[]
): { given: NewTaskGiven; text: string } | null {
  if (!link.compose) {
    return null;
  }
  if (link.compose === "inbox") {
    return { given: NOTHING, text: "" };
  }
  if (link.compose !== "task") {
    return { given: NOTHING, text: link.compose };
  }
  const given: NewTaskGiven = {
    startDate: now.toPlainDate(),
    startTime: null,
    tagIds: link.tag && tagIds.includes(link.tag) ? [link.tag] : [],
  };
  if (!link.start) {
    return { given, text: "" };
  }
  let start: Temporal.ZonedDateTime;
  try {
    start = Temporal.Instant.from(link.start).toZonedDateTimeISO(
      now.timeZoneId
    );
  } catch {
    return { given, text: "" };
  }
  // A widget draws its link ahead of time, so the start can have passed by
  // the time it is tapped.
  if (Temporal.ZonedDateTime.compare(start, now) < 0) {
    start = now.round({
      roundingIncrement: 15,
      roundingMode: "ceil",
      smallestUnit: "minute",
    });
  }
  return {
    given: {
      ...given,
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
    text: "",
  };
}
