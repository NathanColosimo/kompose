import type {
  DeleteScope,
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { RecurrenceScope } from "@kompose/google-cal/schema";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import type { TaskQuestion } from "@kompose/state/hooks/use-tasks";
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
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  finishSubtasksQuestion,
  moveSubtasksQuestion,
  subtasksGoing,
} from "@kompose/state/subtasks";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import { Alert } from "react-native";
import { subtasksDeletedWith } from "@/components/tasks/subtasks";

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

export function askTaskSaveScope(onPick: (scope: UpdateScope) => void) {
  askScope({
    message: SCOPE_DIALOG_COPY.saveTask.description,
    onPick,
    options: TASK_UPDATE_SCOPE_OPTIONS,
    title: SCOPE_DIALOG_COPY.saveTask.title,
  });
}

function askDeleteTask(
  task: Pick<TaskSelectDecoded, "seriesMasterId">,
  subtaskCount: number,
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
  Alert.alert(title, `${subtasksGoing(subtaskCount)}${description}`, [
    { style: "cancel", text: "Cancel" },
    { onPress: () => onDelete("this"), style: "destructive", text: "Delete" },
  ]);
}

/**
 * Asks before a task is deleted. Its subtasks go with it, so the question
 * counts them, from the tasks as they are when it's asked.
 */
export function useAskDeleteTask() {
  const queryClient = useQueryClient();
  return React.useCallback(
    (
      task: Pick<TaskSelectDecoded, "id" | "seriesMasterId">,
      onDelete: (scope: DeleteScope) => void
    ) => {
      const tasks =
        queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY) ?? [];
      askDeleteTask(task, subtasksDeletedWith(tasks, [task]), onDelete);
    },
    [queryClient]
  );
}

/**
 * Finishing tasks with open subtasks: `onAnswer(true)` finishes those too,
 * `false` only the tasks. Cancel finishes nothing.
 */
export function askFinishSubtasks(
  counts: { openCount: number; taskCount: number },
  onAnswer: (finishSubtasks: boolean) => void
) {
  const { message, title } = finishSubtasksQuestion(
    counts.openCount,
    counts.taskCount
  );
  Alert.alert(title, message, [
    { onPress: () => onAnswer(true), text: "Finish all" },
    {
      onPress: () => onAnswer(false),
      text: counts.taskCount === 1 ? "No, just this task" : "No, just these",
    },
    { style: "cancel", text: "Cancel" },
  ]);
}

/**
 * A question an update waits on (`TaskQuestion`). `send` gets the answer's
 * flags; Cancel, or "Keep old dates", sends nothing.
 */
export function askTaskQuestion(
  question: TaskQuestion,
  send: (flags: {
    completeOpenSubtasks?: boolean;
    moveSubtasksInside?: boolean;
  }) => void
) {
  switch (question.kind) {
    case "completeOpenSubtasks":
      askFinishSubtasks(
        { openCount: question.openCount, taskCount: 1 },
        (completeOpenSubtasks) => send({ completeOpenSubtasks })
      );
      return;
    case "moveSubtasksInside": {
      const { message, move, title } = moveSubtasksQuestion(question.subtasks);
      Alert.alert(title, message, [
        { style: "cancel", text: "Keep old dates" },
        { onPress: () => send({ moveSubtasksInside: true }), text: move },
      ]);
      return;
    }
    default:
      question satisfies never;
  }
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
