import type {
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { ChecklistItem } from "@kompose/state/checklist";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import {
  useIsNeverAdded,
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
import type { Dispatch, SetStateAction } from "react";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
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
  next: Draft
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
  failedId,
  initialDraft,
  onClose,
  onCreate,
  parentTaskId = null,
  reading,
  task,
}: {
  editsState: [TaskEdits, Dispatch<SetStateAction<TaskEdits>>];
  /**
   * The add that failed, for a new task opened again. Saving it is a change to
   * that one: when only its answer was lost, a second add would make two.
   */
  failedId?: string;
  initialDraft: TaskDraft;
  onClose: () => void;
  /**
   * `created` resolves to what the server made: one task, or every occurrence
   * of one that repeats. After `takeBack`, a failure is no news.
   */
  onCreate?: (
    task: { id: string } & Pick<
      TaskDraft,
      "startDate" | "startTime" | "tagIds"
    >,
    created: Promise<Task[]>,
    takeBack: () => void
  ) => void;
  /** The task's parent; for a new task, the one it's added to. */
  parentTaskId?: string | null;
  reading: TitleReading | null;
  task: Task | null;
}) {
  const tasksQuery = useTasksQuery();
  const { createTask, deleteTask, updateTask, updateTaskOrAsk } =
    useTaskMutations();
  const askDeleteTask = useAskDeleteTask();
  const askFailedAdd = useAskFailedAdd();
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };

  const tasks = tasksQuery.data ?? [];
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
  // Its page stays open when it couldn't be added, and ✓ adds it again.
  const isLost =
    useIsNeverAdded(task?.id) && !tasks.some((other) => other.id === task?.id);
  const hasChanges = task
    ? isLost || scopeDecisionFor(draft, task).hasChanges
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

  function create(finalRead: ParsedTask | null) {
    const final = {
      ...withReading(initialDraft, finalRead, linkMeta),
      ...edits,
    };
    const fields = writtenFields(final, finalRead);
    if (failedId) {
      const made = tasks.find((other) => other.id === failedId)?.startDate;
      if (fields.recurrence && !(made && fields.startDate?.equals(made))) {
        // Its days are made anew: with the same repeat they would only move.
        updateTaskOrAsk({
          id: failedId,
          scope: "following",
          task: { recurrence: null },
        });
      }
      updateTaskOrAsk({
        id: failedId,
        scope: "following",
        task: { ...fields, status: final.status },
      });
      return;
    }
    const id = uuidv7();
    let isTakenBack = false;
    const created = createTask.mutateAsync({
      ...fields,
      id,
      isException: false,
      onFail: (error, failed) => {
        if (isTakenBack || !failed) {
          return;
        }
        const { changes, tryAgain } = failed;
        const newest = { ...final, ...changes };
        askFailedAdd({
          error,
          // An open page holds what's typed in it, not what was saved from it:
          // that goes from it if only the answer was lost.
          id: changes ? undefined : id,
          onRetry: tryAgain,
          title: changes?.title ?? fields.title,
          typed: {
            // With what was changed in it since, which was typed too.
            edits: changes
              ? changedFields(initialDraft, {
                  ...newest,
                  // Null when the change emptied it.
                  description: newest.description ?? "",
                })
              : edits,
            failedId: id,
            initialDraft,
            kind: "task",
            parentTaskId,
            without: reading?.without ?? new Set(),
          },
        });
      },
      parentTaskId,
      seriesMasterId: null,
      status: final.status,
    });
    created.catch(() => null);
    onCreate?.({ ...final, id }, created, () => {
      isTakenBack = true;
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
      saveOver(task, { ...draft, status });
    }
  }

  // On a saved task a tick or a reorder saves at once, as the Done circle
  // does. Over unsaved notes or items it waits for ✓ with them.
  function arrangeChecklist(description: string) {
    if (task && draft.description === (task.description ?? "")) {
      updateTask.mutate({ id: task.id, scope: "this", task: { description } });
    }
    updateDraft((current) => ({ ...current, description }));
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
    /** A checklist item becomes a subtask with its text. */
    makeSubtask: canNest
      ? (item: ChecklistItem) =>
          createTask.mutate({
            id: uuidv7(),
            parentTaskId: task.id,
            status: item.done ? "done" : "todo",
            title: item.text,
          })
      : undefined,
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
