import type {
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { TASK_WRITE_KEY } from "@kompose/state/atoms/tasks";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import {
  asWritten,
  useTaskChecklist,
} from "@kompose/state/hooks/use-task-checklist";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { outsideParent } from "@kompose/state/subtasks";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { resolvedTitle, withReading } from "@kompose/state/task-reading";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  haveTaskTagIdsChanged,
  taskRecurrenceEquals,
} from "@kompose/state/task-recurrence";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useIsMutating } from "@tanstack/react-query";
import type { Dispatch, SetStateAction } from "react";
import { useEffect } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import { useAskFailedAdd } from "@/lib/failed-add";
import { askTaskSaveScope, useAskDeleteTask } from "@/lib/scope-alert";

export interface TaskDraft extends TaskFormValues {
  status: "todo" | "in_progress" | "done";
}
export function newTaskDraft(
  given: Pick<TaskDraft, "dueDate" | "startDate" | "startTime" | "tagIds">
): TaskDraft {
  return {
    ...given,
    description: "",
    durationMinutes: 30,
    links: [],
    recurrence: null,
    status: "todo",
    title: "",
  };
}

export function draftFromTask(task: Task): TaskDraft {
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

function writtenFields(draft: TaskDraft, read: ParsedTask | null) {
  return {
    description: draft.description.trim() || null,
    dueDate: draft.dueDate,
    durationMinutes: draft.durationMinutes,
    links: draft.links,
    recurrence: draft.recurrence,
    startDate: draft.startDate,
    startTime: draft.startTime,
    tagIds: draft.tagIds,
    title: resolvedTitle(draft, read),
  };
}

function scopeDecisionFor(draft: TaskDraft, task: Task) {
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

/** Only what the user has set by hand. */
export type TaskEdits = Partial<TaskDraft>;

/**
 * Compared by value, because a change can rebuild what it leaves the same:
 * moving an event's day makes new objects for its unchanged times.
 */
export function changedFields<Draft extends object>(
  shown: Draft,
  next: Partial<Draft>
): Partial<Draft> {
  // Object.entries and fromEntries widen the draft's keys to string.
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(shown[key as keyof Draft])
    )
  ) as Partial<Draft>;
}

export interface TitleReading {
  /** Titles and durations of the links read so far, by address. */
  linkMeta: Record<string, LinkMeta>;
  parse: MagicParse;
  resolve: () => Promise<ParsedTask | null>;
  /** The parts of the reading taken off it (`readingWithout`). */
  without: ReadonlySet<string>;
}

export function useTaskEditor({
  editsState: [edits, setEdits],
  initialDraft,
  onClose,
  onCreate,
  parentTaskId = null,
  reading,
  task,
}: {
  editsState: [TaskEdits, Dispatch<SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  onClose: () => void;
  /**
   * `created` resolves to what the server made: one task, or every occurrence
   * of one that repeats. After `takeBack`, a failure is no news.
   */
  onCreate?: (
    task: Pick<TaskDraft, "startDate" | "startTime" | "tagIds">,
    created: Promise<Task[]>,
    takeBack: () => void
  ) => void;
  /** The task's parent; for a new task, the one it's added to. */
  parentTaskId?: string | null;
  reading: TitleReading | null;
  task: Task | null;
}) {
  const tasksQuery = useTasksQuery();
  const { createTask, deleteTask, updateTaskOrAsk } = useTaskMutations();
  const askDeleteTask = useAskDeleteTask();
  const askFailedAdd = useAskFailedAdd();
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const tasks = tasksQuery.data ?? [];
  // The list has a tick, and loses one that failed, a moment before `task` and
  // `initialDraft` are drawn again.
  const listed = tasks.find((other) => other.id === task?.id) ?? task;
  const saved = task && { ...task, description: listed?.description ?? null };
  const untouched = withReading(
    saved
      ? { ...initialDraft, description: saved.description ?? "" }
      : initialDraft,
    read,
    linkMeta
  );
  const draft = { ...untouched, ...edits };
  const { arrangeChecklist, makeSubtask, withMovingItems } = useTaskChecklist({
    changeDescription: (change) =>
      updateDraft((current) => ({
        ...current,
        description: change(current.description),
      })),
    description: draft.description,
    onSubtaskFailed: Alert.alert,
    task: saved,
  });
  // An edit that's the same as the saved task isn't one: the page follows the
  // task again. Not while a save is on its way, as it can still fail. In an
  // effect, because the edits belong to the component above.
  const isSaving = useIsMutating({ mutationKey: TASK_WRITE_KEY }) > 0;
  const hasSavedEdits =
    Object.keys(changedFields(untouched, edits)).length <
    Object.keys(edits).length;
  useEffect(() => {
    if (task && hasSavedEdits && !isSaving) {
      setEdits((current) => changedFields(untouched, current));
    }
  });
  const written = {
    ...draft,
    description: withMovingItems(draft.description),
  };

  const parent = tasks.find((other) => other.id === parentTaskId) ?? null;
  const scheduleError = parent ? outsideParent(draft, parent) : null;
  // Subtasks are one level deep, and neither they nor their parent repeats.
  const canNest =
    task !== null &&
    !(task.parentTaskId || task.seriesMasterId || draft.recurrence);
  const canRepeat = !(
    parent || tasks.some((other) => other.parentTaskId === task?.id)
  );

  function updateDraft(updater: (previous: TaskDraft) => TaskDraft) {
    setEdits((current) => {
      const shown = { ...untouched, ...current };
      const next = updater(shown);
      // A repeat can't end before the task starts.
      if (
        next.startDate &&
        next.recurrence?.until &&
        Temporal.PlainDate.compare(
          next.startDate,
          Temporal.PlainDate.from(next.recurrence.until)
        ) > 0
      ) {
        next.recurrence = {
          ...next.recurrence,
          until: next.startDate.toString(),
        };
      }
      // Only what this change touched becomes the user's own.
      return { ...current, ...changedFields(shown, next) };
    });
  }

  const savedTitle = resolvedTitle(draft, read);
  const canSave = Boolean(
    savedTitle &&
      draft.durationMinutes > 0 &&
      (!draft.recurrence || draft.startDate) &&
      !scheduleError
  );
  const hasChanges = saved
    ? scopeDecisionFor(
        { ...written, description: asWritten(written.description) },
        { ...saved, description: asWritten(saved.description ?? "") }
      ).hasChanges
    : JSON.stringify({ ...initialDraft, ...edits }) !==
      JSON.stringify(initialDraft);

  function commitUpdate(
    target: Task,
    nextDraft: TaskDraft,
    scope: UpdateScope
  ) {
    // The status goes on this occurrence alone; the server keeps it when a
    // "following" save also changes the series.
    const statusChanged = nextDraft.status !== target.status;
    // A question it has to ask first (`TaskQuestionAlerts`) outlives the page.
    updateTaskOrAsk({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        ...writtenFields(nextDraft, null),
      },
    });
    onClose();
  }

  function saveOver(target: Task, nextDraft: TaskDraft) {
    const { decision } = scopeDecisionFor(nextDraft, target);
    if (decision.action !== "prompt") {
      commitUpdate(target, nextDraft, decision.scope);
      return;
    }
    askTaskSaveScope((scope) => commitUpdate(target, nextDraft, scope));
  }

  // React Compiler skips the hook if this is a `function`, as it names itself.
  const create = (finalRead: ParsedTask | null) => {
    const final = {
      ...withReading(initialDraft, finalRead, linkMeta),
      ...edits,
    };
    const fields = writtenFields(final, finalRead);
    const created = createTask.mutateAsync({
      ...fields,
      failureMessage: null,
      isException: false,
      parentTaskId,
      seriesMasterId: null,
      status: "todo",
    });
    let isTakenBack = false;
    created.catch((error) => {
      if (isTakenBack) {
        return;
      }
      askFailedAdd({
        error,
        onRetry: () => create(finalRead),
        title: fields.title,
        typed: {
          edits,
          initialDraft,
          kind: "task",
          parentTaskId,
          without: reading?.without ?? new Set(),
        },
      });
    });
    onCreate?.(final, created, () => {
      isTakenBack = true;
    });
  };

  function save() {
    if (!canSave) {
      return;
    }
    if (task) {
      saveOver(task, written);
      return;
    }
    onClose();
    if (!reading || reading.parse.status === "done") {
      create(read);
      return;
    }
    // ✓ can beat the model's first load; wait for its reading of the title.
    reading.resolve().then(create);
  }

  function toggleDone() {
    if (!task) {
      return;
    }
    const status = draft.status === "done" ? "todo" : "done";
    if (!hasChanges) {
      updateTaskOrAsk({ id: task.id, scope: "this", task: { status } });
      onClose();
      return;
    }
    if (canSave) {
      saveOver(task, { ...written, status });
    }
  }

  function requestDelete() {
    if (!task) {
      return;
    }
    const { id } = task;
    askDeleteTask(task, (scope) => {
      deleteTask.mutate({ id, scope });
      onClose();
    });
  }

  return {
    canNest,
    canRepeat,
    canSave,
    draft,
    hasChanges,
    makeSubtask: canNest ? makeSubtask : undefined,
    parent,
    requestDelete,
    save,
    savedTitle,
    scheduleError,
    arrangeChecklist,
    toggleDone,
    updateDraft,
  };
}
