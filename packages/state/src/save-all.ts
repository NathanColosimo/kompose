import type { Task } from "@kompose/api/routers/task/contract";
import type { StateConfig } from "./config";
import { errorMessage, isRefused } from "./errors";

/** More names than this are a count: "12 of 60 tasks". */
const MAX_NAMED = 3;

/**
 * Saves each task on its own, as one step for Undo. Says once which ones
 * failed, and offers to send those again that can still go through.
 */
export async function saveAll(
  notifyError: StateConfig["notifyError"],
  verb: string,
  sent: Task[],
  save: (task: Task) => Promise<unknown>
) {
  const results = await Promise.allSettled(sent.map(save));
  const failed = results.flatMap((result, at) => {
    const task = sent[at];
    return task && result.status === "rejected"
      ? [{ reason: result.reason, task }]
      : [];
  });
  const [first] = failed;
  if (!first) {
    return;
  }
  const title = `Couldn't ${verb} ${
    failed.length > MAX_NAMED
      ? `${failed.length} of ${sent.length} tasks`
      : failed.map(({ task }) => `“${task.title || "(No title)"}”`).join(", ")
  }`;
  // What the server refused, it would refuse again. But a subtask can have
  // been refused only because its task, still to be sent again, didn't move.
  const lost = new Set(
    failed.flatMap((failure) =>
      isRefused(failure.reason) ? [] : [failure.task.id]
    )
  );
  const again = failed.filter(
    ({ task }) => lost.has(task.id) || lost.has(task.parentTaskId ?? "")
  );
  const { reason } = again[0] ?? first;
  if (again.length > 0) {
    const tasks = again.map(({ task }) => task);
    notifyError?.(reason, {
      title,
      tryAgain: () => saveAll(notifyError, verb, tasks, save),
    });
  } else {
    notifyError?.(
      new Error(`${title}. ${errorMessage(reason)}`, { cause: reason })
    );
  }
}
