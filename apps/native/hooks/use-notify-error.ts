import type { Task } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import type { StateConfig } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { changedFields, draftFromTask } from "@/hooks/use-task-editor";
import {
  readAgain,
  useAskFailedSave,
  useHasSessionEnded,
} from "@/lib/failed-save";

/** Shows a failed write. One that held what was typed in a task gives it back. */
export function useNotifyError(): NonNullable<StateConfig["notifyError"]> {
  const queryClient = useQueryClient();
  const askFailedSave = useAskFailedSave();
  const hasSessionEnded = useHasSessionEnded();
  return (error, failed) => {
    if (hasSessionEnded()) {
      return;
    }
    const edit = failed?.edit;
    if (!edit) {
      Alert.alert(errorMessage(error));
      return;
    }
    // A save writes every field. Only what it changed is what was typed: the
    // rest is the task's own, which may be newer by the time it opens.
    const before = draftFromTask(edit.before);
    const edits = changedFields(before, {
      ...before,
      ...edit.task,
      description: edit.task.description ?? "",
    });
    askFailedSave({
      error,
      hasChanged: async () => {
        await readAgain(queryClient, TASKS_QUERY_KEY);
        const tasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
        return failed.hasChanged?.(tasks ?? []) ?? false;
      },
      onRetry: failed.tryAgain,
      title: edits.title ?? before.title,
      typed: () => ({ edits, id: edit.before.id, kind: "task edit" }),
    });
  };
}
