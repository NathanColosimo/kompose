import { Temporal } from "temporal-polyfill";
import type { TaskDraft } from "@/hooks/use-task-editor";

/** What a new task has before anything is typed: its start and its tags. */
export type NewTaskGiven = Pick<
  TaskDraft,
  "startDate" | "startTime" | "tagIds"
>;

const NOTHING: NewTaskGiven = { startDate: null, startTime: null, tagIds: [] };

/**
 * What a task added from `list` ("inbox", "today", "upcoming" or a tag's
 * ID) starts with: no date from Inbox, today from Today, tomorrow from
 * Upcoming, and the tag from a tag's list.
 */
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
 * What the composer opens with for a link to the Tasks screen, or `null`
 * when the link asks for no new task. `compose=inbox` is a task with no
 * date. `compose=task` is a task for today, at `start` when the link has
 * one. Any other `compose` is the text to start from. Any app can open a
 * `kompose://` link, so a `start` that isn't a moment and a `tag` that isn't
 * one of the user's are left out.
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
