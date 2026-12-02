import { Temporal } from "temporal-polyfill";

/** What `/task/new` reads from its link; see `app/task/new.tsx`. */
interface NewTaskParams {
  startDate?: string;
  startTime?: string;
  tagId?: string;
}

/**
 * The new task a link to the Tasks screen asks for, or `null` when it asks
 * for none. `compose=inbox` is a task with no date. `compose=task` is a task
 * for today, at `start` when the link has one. Any app can open a
 * `kompose://` link, so a `start` that isn't a moment and a `tag` that isn't
 * one of the user's are left out.
 */
export function newTaskParamsFromLink(
  link: { compose?: string; start?: string; tag?: string },
  now: Temporal.ZonedDateTime,
  tagIds: readonly string[]
): NewTaskParams | null {
  if (link.compose === "inbox") {
    return {};
  }
  if (link.compose !== "task") {
    return null;
  }
  const params: NewTaskParams = { startDate: now.toPlainDate().toString() };
  if (link.tag && tagIds.includes(link.tag)) {
    params.tagId = link.tag;
  }
  if (!link.start) {
    return params;
  }
  let start: Temporal.ZonedDateTime;
  try {
    start = Temporal.Instant.from(link.start).toZonedDateTimeISO(
      now.timeZoneId
    );
  } catch {
    return params;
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
  params.startDate = start.toPlainDate().toString();
  params.startTime = start.toPlainTime().toString({ smallestUnit: "minute" });
  return params;
}
