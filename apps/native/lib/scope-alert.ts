import type {
  DeleteScope,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import type { RecurrenceScopeOption } from "@kompose/state/recurrence-scope-options";
import {
  SCOPE_DIALOG_COPY,
  TASK_DELETE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { Alert } from "react-native";

/**
 * Asks which occurrences of a repeating task or event an action applies to.
 * A native alert, so it shows over a sheet and takes no state of its own;
 * Cancel calls nothing.
 */
export function askScope<TScope extends string>({
  destructive = false,
  message,
  onPick,
  options,
  title,
}: {
  destructive?: boolean;
  message: string;
  onPick: (scope: TScope) => void;
  options: readonly RecurrenceScopeOption<TScope>[];
  title: string;
}) {
  Alert.alert(title, message, [
    ...options.map((option) => ({
      onPress: () => onPick(option.value),
      style: destructive ? ("destructive" as const) : ("default" as const),
      text: option.label,
    })),
    { style: "cancel", text: "Cancel" },
  ]);
}

/**
 * Asks before a task is deleted, because there is no undo: which
 * occurrences for a repeating task, a plain confirmation otherwise.
 */
export function askDeleteTask(
  task: Pick<TaskSelectDecoded, "seriesMasterId">,
  onDelete: (scope: DeleteScope) => void
) {
  if (task.seriesMasterId) {
    askScope({
      destructive: true,
      message: SCOPE_DIALOG_COPY.deleteTask.description,
      onPick: onDelete,
      options: TASK_DELETE_SCOPE_OPTIONS,
      title: SCOPE_DIALOG_COPY.deleteTask.title,
    });
    return;
  }
  const { description, title } = SCOPE_DIALOG_COPY.deleteTaskAlone;
  Alert.alert(title, description, [
    { style: "cancel", text: "Cancel" },
    { onPress: () => onDelete("this"), style: "destructive", text: "Delete" },
  ]);
}
