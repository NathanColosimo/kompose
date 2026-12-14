import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { blockToConfirmOnDone, slotWhen } from "@kompose/state/task-blocks";
import { formatDuration } from "@kompose/state/temporal-utils";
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
  // Among several tasks, the one it is about.
  const which = tasks.length > 1 ? `${only.task.title}, ` : "";
  return {
    asked,
    message: `${which}${slotWhen(only.block, clock.timeZone)}. ${ONLY_CONFIRMED}`,
    title: `Count the last block (${formatDuration(only.block.durationMinutes)}) as worked?`,
  };
}
