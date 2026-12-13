import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { blockToConfirmOnDone } from "@kompose/state/task-blocks";
import { formatDuration, formatEventWhen } from "@kompose/state/temporal-utils";
import type { Temporal } from "temporal-polyfill";

const ONLY_CONFIRMED = "Only time you confirm counts as worked.";

/**
 * What to ask before `tasks` are marked done: each one's block that ended
 * unconfirmed. Null when there is none, so nothing is asked.
 */
export function workedQuestion(
  tasks: readonly TaskSelectDecoded[],
  clock: { now: Temporal.ZonedDateTime; timeZone: string }
) {
  const asked = tasks.flatMap((task) => {
    const block =
      task.status === "done" ? undefined : blockToConfirmOnDone(task, clock);
    return block ? [{ block, task }] : [];
  });
  const [only] = asked;
  if (!only) {
    return null;
  }
  if (asked.length > 1) {
    const which = asked.map(
      ({ block, task }) =>
        `${task.title} (${formatDuration(block.durationMinutes)})`
    );
    return {
      asked,
      message: `${which.join(", ")}. ${ONLY_CONFIRMED}`,
      title: `Count the last blocks of ${asked.length} tasks as worked?`,
    };
  }
  const last = only.block;
  const start = last.startDate.toZonedDateTime({
    plainTime: last.startTime,
    timeZone: clock.timeZone,
  });
  const end = start.add({ minutes: last.durationMinutes });
  // Among several tasks, the one it is about.
  const which = tasks.length > 1 ? `${only.task.title}, ` : "";
  return {
    asked,
    message: `${which}${formatEventWhen(start, end)}. ${ONLY_CONFIRMED}`,
    title: `Count the last block (${formatDuration(last.durationMinutes)}) as worked?`,
  };
}
