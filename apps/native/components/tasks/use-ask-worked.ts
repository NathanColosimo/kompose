import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import { useStore } from "jotai";
import { useCallback } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import { workedQuestion } from "@/components/tasks/worked-question";

/** Counts the task's last block as worked, its whole length. */
type ConfirmBlock = (taskId: string) => void;

/**
 * Marks tasks done, first asking "Count the last block as worked?" when one
 * of them has a block that ended unconfirmed: worked time is never assumed.
 *
 * `complete` writes the done status and, once a task's write has saved,
 * calls the `confirm` it is given for it (null for No, or when nothing was
 * asked). Done goes first: an editor's save carries the slot it shows, and
 * confirming the block moves a split task on to its next one. A failed
 * done leaves the block as it was. Cancel calls `onCancel` and writes
 * nothing.
 */
export function useAskWorkedBeforeDone() {
  const store = useStore();
  const {
    updateBlock: { mutate: updateBlock },
  } = useTaskBlocks();
  // Stable: the calendar's day columns are drawn again when a handler
  // they take changes.
  return useCallback(
    (
      tasks: readonly TaskSelectDecoded[],
      complete: (confirm: ConfirmBlock | null) => void,
      onCancel?: () => void
    ) => {
      const timeZone = store.get(timezoneAtom);
      // The clock's atom ticks each minute: a block that ended since would
      // be passed over.
      const question = workedQuestion(tasks, {
        now: Temporal.Now.zonedDateTimeISO(timeZone),
        timeZone,
      });
      if (!question) {
        complete(null);
        return;
      }
      const blocks = new Map(
        question.asked.map(({ block, task }) => [task.id, block])
      );
      const confirm = (taskId: string) => {
        const block = blocks.get(taskId);
        if (block) {
          updateBlock({
            block: { workedMinutes: block.durationMinutes },
            blockId: block.id,
          });
        }
      };
      Alert.alert(question.title, question.message, [
        { onPress: onCancel, style: "cancel", text: "Cancel" },
        { onPress: () => complete(null), text: "No, just complete" },
        {
          isPreferred: true,
          onPress: () => complete(confirm),
          text: "Yes, count it",
        },
      ]);
    },
    [store, updateBlock]
  );
}
