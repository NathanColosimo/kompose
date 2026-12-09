import type {
  DeleteScope,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import type { RecurrenceScope, SendUpdates } from "@kompose/google-cal/schema";
import type {
  EventSaveChanges,
  RecurrenceScopeOption,
} from "@kompose/state/recurrence-scope-options";
import {
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
  TASK_DELETE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { Alert } from "react-native";

/**
 * Asks which occurrences of a repeating task or event an action applies to.
 * A native alert, so it shows over a page and takes no state of its own;
 * Cancel calls nothing. An alert can't grey a button out, so pass only the
 * scopes the action can use and say in `message` why any are missing.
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
 * Asks, as Google Calendar does when a save changes who is invited, whether
 * to email the guests. `onPick` gets Google's `sendUpdates`, or nothing at
 * once when the guests didn't change; Cancel goes back to the editor.
 */
export function askGuestInvitations(
  changed: boolean,
  onPick: (sendUpdates: SendUpdates | undefined) => void
) {
  if (!changed) {
    onPick(undefined);
    return;
  }
  Alert.alert(
    "Send invitations?",
    "Google Calendar can email the guests about this change.",
    [
      { onPress: () => onPick("all"), text: "Send" },
      { onPress: () => onPick("none"), text: "Don't send" },
      { style: "cancel", text: "Cancel" },
    ]
  );
}

/**
 * Asks which events of a series a save of `changes` applies to. When no
 * scope can take it (the series hasn't loaded, or the edit moves both the
 * day and the calendar), says which, with "Try again" for a failed load.
 */
export function askEventSaveScope(
  changes: EventSaveChanges,
  onPick: (scope: RecurrenceScope) => void,
  retry: () => void
) {
  const off = eventSaveDisabledScopes(changes);
  const options = RECURRENCE_SCOPE_OPTIONS.filter(
    (option) => !off[option.value]
  );
  const { title } = SCOPE_DIALOG_COPY.saveEvent;
  const message = eventSaveDescription(changes);
  if (options.length > 0) {
    askScope({ message, onPick, options, title });
    return;
  }
  Alert.alert(
    title,
    message,
    changes.seriesRuleFailed
      ? [
          { style: "cancel", text: "Cancel" },
          { onPress: retry, text: "Try again" },
        ]
      : undefined
  );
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

/**
 * Asks before an event is deleted, as `askDeleteTask` does a task: which
 * occurrences for a repeating one, a plain confirmation otherwise.
 */
export function askDeleteEvent(
  repeats: boolean,
  onDelete: (scope: RecurrenceScope) => void
) {
  if (repeats) {
    askScope({
      destructive: true,
      message: SCOPE_DIALOG_COPY.deleteEvent.description,
      onPick: onDelete,
      options: RECURRENCE_SCOPE_OPTIONS,
      title: SCOPE_DIALOG_COPY.deleteEvent.title,
    });
    return;
  }
  Alert.alert("Delete event?", "This can't be undone.", [
    { style: "cancel", text: "Cancel" },
    { onPress: () => onDelete("this"), style: "destructive", text: "Delete" },
  ]);
}
