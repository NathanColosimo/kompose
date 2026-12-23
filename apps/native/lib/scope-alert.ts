import type { RespondToEventInput } from "@kompose/api/routers/google-cal/contract";
import type {
  DeleteScope,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { EventAnswer } from "@kompose/google-cal/event-guests";
import type { RecurrenceScope } from "@kompose/google-cal/schema";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import type {
  EventSaveChanges,
  RecurrenceScopeOption,
} from "@kompose/state/recurrence-scope-options";
import {
  ANSWER_SCOPE_OPTIONS,
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
  TASK_DELETE_SCOPE_OPTIONS,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import { Alert } from "react-native";

/**
 * An alert can't grey a button out, so pass only the scopes the action can
 * use and say in `message` why any are missing.
 */
function askScope<TScope extends string>({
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

export function askAnswerScope(
  answer: EventAnswer,
  onPick: (scope: RespondToEventInput["scope"]) => void
) {
  const { description, title } = SCOPE_DIALOG_COPY.answerEvent;
  askScope({
    message: description(answer),
    onPick,
    options: ANSWER_SCOPE_OPTIONS,
    title,
  });
}

export function askTaskSaveScope(onPick: (scope: UpdateScope) => void) {
  askScope({
    message: SCOPE_DIALOG_COPY.saveTask.description,
    onPick,
    options: TASK_UPDATE_SCOPE_OPTIONS,
    title: SCOPE_DIALOG_COPY.saveTask.title,
  });
}

/** Asks before a task is deleted, and says when its subtasks go with it. */
export function useAskDeleteTask() {
  const queryClient = useQueryClient();
  return React.useCallback(
    (
      task: Pick<Task, "id" | "seriesMasterId">,
      onDelete: (scope: DeleteScope) => void
    ) => {
      const hasSubtasks = queryClient
        .getQueryData<Task[]>(TASKS_QUERY_KEY)
        ?.some((other) => other.parentTaskId === task.id);
      askDeleteTask(task, hasSubtasks ?? false, onDelete);
    },
    [queryClient]
  );
}

function askDeleteTask(
  task: Pick<Task, "seriesMasterId">,
  hasSubtasks: boolean,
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
  const subtasks = hasSubtasks ? "Its subtasks are deleted with it. " : "";
  Alert.alert(title, `${subtasks}${description}`, [
    { style: "cancel", text: "Cancel" },
    { onPress: () => onDelete("this"), style: "destructive", text: "Delete" },
  ]);
}

/**
 * Asks before an event is deleted, because there is no undo: which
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
