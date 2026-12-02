import type {
  LinkMeta,
  TaskRecurrence,
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  SCOPE_DIALOG_COPY,
  TASK_DELETE_SCOPE_OPTIONS,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  haveTaskTagIdsChanged,
  taskRecurrenceEquals,
} from "@kompose/state/task-recurrence";
import { useState } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import { askScope } from "@/lib/scope-alert";

export interface TaskDraft {
  description: string;
  dueDate: Temporal.PlainDate | null;
  durationMinutes: number;
  links: LinkMeta[];
  recurrence: TaskRecurrence | null;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
  status: "todo" | "in_progress" | "done";
  tagIds: string[];
  title: string;
}

export function newTaskDraft(
  dates: Pick<TaskDraft, "dueDate" | "startDate" | "startTime">
): TaskDraft {
  return {
    ...dates,
    description: "",
    durationMinutes: 30,
    links: [],
    recurrence: null,
    status: "todo",
    tagIds: [],
    title: "",
  };
}

export function draftFromTask(task: TaskSelectDecoded): TaskDraft {
  return {
    description: task.description ?? "",
    dueDate: task.dueDate,
    durationMinutes: task.durationMinutes,
    links: task.links ?? [],
    recurrence: task.recurrence ?? null,
    startDate: task.startDate,
    startTime: task.startTime,
    status: task.status,
    tagIds: task.tags.map((tag) => tag.id),
    title: task.title,
  };
}

/** The title as typed, or the first link's title (or host) when blank. */
function resolvedTitle(draft: TaskDraft): string {
  const title = draft.title.trim();
  const first = draft.links[0];
  if (title || !first) {
    return title;
  }
  return first.title ?? new URL(first.url).hostname;
}

/** The scope decision for saving `draft` over `task`, and whether it changed. */
function scopeDecisionFor(draft: TaskDraft, task: TaskSelectDecoded) {
  const hasCoreFieldChanges = haveTaskCoreFieldsChanged({
    next: draft,
    previous: task,
  });
  const previousTagIds = task.tags.map((tag) => tag.id);
  const hasChanges =
    hasCoreFieldChanges ||
    JSON.stringify(task.links ?? []) !== JSON.stringify(draft.links) ||
    !taskRecurrenceEquals(task.recurrence, draft.recurrence) ||
    haveTaskTagIdsChanged(previousTagIds, draft.tagIds);
  return {
    decision: getTaskUpdateScopeDecision({
      hasCoreFieldChanges,
      isSeriesMaster: task.seriesMasterId === task.id,
      isRecurring: task.seriesMasterId !== null,
      nextRecurrence: draft.recurrence,
      nextTagIds: draft.tagIds,
      previousRecurrence: task.recurrence,
      previousTagIds,
    }),
    hasChanges,
  };
}

/**
 * The task editor's draft and what it can do with it. `task` is the task
 * being edited, or null for a new one. Every action that finishes the edit
 * calls `onClose`; see documents/mobile-task-editor.md.
 */
export function useTaskEditor({
  initialDraft,
  onClose,
  task,
}: {
  initialDraft: TaskDraft;
  onClose: () => void;
  task: TaskSelectDecoded | null;
}) {
  const { createTask, updateTask, deleteTask } = useTasks();
  const [draft, setDraft] = useState(initialDraft);

  function updateDraft(updater: (previous: TaskDraft) => TaskDraft) {
    setDraft((current) => {
      const next = updater(current);
      // A repeat can't end before the task starts.
      if (
        next.startDate &&
        next.recurrence?.until &&
        Temporal.PlainDate.compare(
          next.startDate,
          Temporal.PlainDate.from(next.recurrence.until)
        ) > 0
      ) {
        return {
          ...next,
          recurrence: { ...next.recurrence, until: next.startDate.toString() },
        };
      }
      return next;
    });
  }

  const canSave = Boolean(
    resolvedTitle(draft) &&
      draft.durationMinutes > 0 &&
      (!draft.recurrence || draft.startDate)
  );
  const hasChanges = task
    ? scopeDecisionFor(draft, task).hasChanges
    : JSON.stringify(draft) !== JSON.stringify(initialDraft);

  function commitUpdate(
    target: TaskSelectDecoded,
    nextDraft: TaskDraft,
    scope: UpdateScope
  ) {
    // The status goes on this occurrence alone; the server keeps it when a
    // "following" save also changes the series.
    const statusChanged = nextDraft.status !== target.status;
    updateTask.mutate({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        description: nextDraft.description.trim() || null,
        dueDate: nextDraft.dueDate,
        durationMinutes: nextDraft.durationMinutes,
        links: nextDraft.links,
        recurrence: nextDraft.recurrence,
        startDate: nextDraft.startDate,
        startTime: nextDraft.startTime,
        tagIds: nextDraft.tagIds,
        title: resolvedTitle(nextDraft),
      },
    });
    onClose();
  }

  /** Saves `nextDraft`, asking for the scope first when the task repeats. */
  function saveOver(target: TaskSelectDecoded, nextDraft: TaskDraft) {
    const { decision } = scopeDecisionFor(nextDraft, target);
    if (decision.action !== "prompt") {
      commitUpdate(target, nextDraft, decision.scope);
      return;
    }
    askScope({
      message: SCOPE_DIALOG_COPY.saveTask.description,
      onPick: (scope) => commitUpdate(target, nextDraft, scope),
      options: TASK_UPDATE_SCOPE_OPTIONS,
      title: SCOPE_DIALOG_COPY.saveTask.title,
    });
  }

  function save() {
    if (!canSave) {
      return;
    }
    if (task) {
      saveOver(task, draft);
      return;
    }
    createTask.mutate({
      description: draft.description.trim() || null,
      dueDate: draft.dueDate,
      durationMinutes: draft.durationMinutes,
      isException: false,
      links: draft.links,
      recurrence: draft.recurrence,
      seriesMasterId: null,
      startDate: draft.startDate,
      startTime: draft.startTime,
      status: "todo",
      tagIds: draft.tagIds,
      title: resolvedTitle(draft),
    });
    onClose();
  }

  /**
   * Marks the task done (or not done) and closes. Unsaved edits save with
   * it, so they're never dropped.
   */
  function toggleDone() {
    if (!task) {
      return;
    }
    const status = draft.status === "done" ? "todo" : "done";
    if (!hasChanges) {
      updateTask.mutate({ id: task.id, scope: "this", task: { status } });
      onClose();
      return;
    }
    if (canSave) {
      saveOver(task, { ...draft, status });
    }
  }

  function requestDelete() {
    if (!task) {
      return;
    }
    const { id } = task;
    if (task.seriesMasterId) {
      askScope({
        destructive: true,
        message: SCOPE_DIALOG_COPY.deleteTask.description,
        onPick: (scope) => {
          deleteTask.mutate({ id, scope });
          onClose();
        },
        options: TASK_DELETE_SCOPE_OPTIONS,
        title: SCOPE_DIALOG_COPY.deleteTask.title,
      });
      return;
    }
    // No undo: confirm first, as web does.
    const { description, title } = SCOPE_DIALOG_COPY.deleteTaskAlone;
    Alert.alert(title, description, [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => {
          deleteTask.mutate({ id, scope: "this" });
          onClose();
        },
        style: "destructive",
        text: "Delete",
      },
    ]);
  }

  return {
    canSave,
    draft,
    hasChanges,
    requestDelete,
    save,
    toggleDone,
    updateDraft,
  };
}
