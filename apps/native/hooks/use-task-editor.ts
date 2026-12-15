import type {
  LinkMeta,
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { withEditedSlot } from "@kompose/state/task-blocks";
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
import { useAskWorkedBeforeDone } from "@/components/tasks/use-ask-worked";
import { askDeleteTask, askTaskSaveScope } from "@/lib/scope-alert";

/** A failed save has shown the app's alert and rolled back (`useTasks`). */
const ignoreFailure = () => undefined;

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
}

export function useTaskEditor({
  editsState: [edits, setEdits],
  initialDraft,
  onClose,
  onCreate,
  reading,
  task,
}: {
  editsState: [TaskEdits, Dispatch<SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  onClose: () => void;
  /**
   * `created` resolves to what the server made: one task, or every occurrence
   * of one that repeats.
   */
  onCreate?: (
    task: Pick<TaskDraft, "startDate" | "startTime" | "tagIds">,
    created: Promise<TaskSelectDecoded[]>
  ) => void;
  reading: TitleReading | null;
  task: TaskSelectDecoded | null;
}) {
  const { createTask, updateTask, deleteTask } = useTasks();
  const askWorked = useAskWorkedBeforeDone();
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };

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
      // On a saved task, an edit put back as it was is dropped: the page
      // then follows the task, as when a block's choice moves a split
      // task's slot, and ✓ won't move it back. On a new one, only what
      // this change touched becomes the user's own.
      return task
        ? changedFields(untouched, next)
        : { ...current, ...changedFields(shown, next) };
    });
  }

  const savedTitle = resolvedTitle(draft, read);
  const canSave = Boolean(
    savedTitle &&
      draft.durationMinutes > 0 &&
      (!draft.recurrence || draft.startDate)
  );
  const hasChanges = task
    ? scopeDecisionFor(draft, task).hasChanges
    : JSON.stringify({ ...initialDraft, ...edits }) !==
      JSON.stringify(initialDraft);

  function commitUpdate(
    target: TaskSelectDecoded,
    nextDraft: TaskDraft,
    scope: UpdateScope
  ) {
    // The status goes on this occurrence alone; the server keeps it when a
    // "following" save also changes the series.
    const statusChanged = nextDraft.status !== target.status;
    const { durationMinutes, startDate, startTime, ...fields } = writtenFields(
      nextDraft,
      null
    );
    const slot = { durationMinutes, startDate, startTime };
    // The slot goes only when edited: a block's choice can move a split
    // task's slot on the server before the page hears of it, and sending
    // the one shown would move it back.
    const slotEdited = haveTaskCoreFieldsChanged({
      next: { ...target, ...slot },
      previous: target,
    });
    const saved = updateTask.mutateAsync({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        ...fields,
        ...(slotEdited ? slot : {}),
      },
    });
    saved.catch(ignoreFailure);
    onClose();
    return saved;
  }

  function saveOver(target: TaskSelectDecoded, nextDraft: TaskDraft) {
    const { decision } = scopeDecisionFor(nextDraft, target);
    if (decision.action !== "prompt") {
      return commitUpdate(target, nextDraft, decision.scope);
    }
    askTaskSaveScope((scope) => commitUpdate(target, nextDraft, scope));
  }

  function create(finalRead: ParsedTask | null) {
    const final = {
      ...withReading(initialDraft, finalRead, linkMeta),
      ...edits,
    };
    const created = createTask.mutateAsync({
      ...writtenFields(final, finalRead),
      isException: false,
      seriesMasterId: null,
      status: "todo",
    });
    // A failed add has shown its alert (`useTasks`).
    created.catch(() => undefined);
    onCreate?.(final, created);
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

  /** `onCancel`: the user cancelled a question asked before completing it. */
  function toggleDone(onCancel?: () => void) {
    if (!task) {
      return;
    }
    const status = draft.status === "done" ? "todo" : "done";
    if (hasChanges && !canSave) {
      return;
    }
    const write = () => {
      if (hasChanges) {
        return saveOver(task, { ...draft, status });
      }
      const saved = updateTask.mutateAsync({
        id: task.id,
        scope: "this",
        task: { status },
      });
      saved.catch(ignoreFailure);
      onClose();
      return saved;
    };
    if (status === "todo") {
      write();
      return;
    }
    askWorked(
      [withEditedSlot(task, draft)],
      (confirm) => write()?.then(() => confirm?.(task.id), ignoreFailure),
      onCancel
    );
  }

  /**
   * Add time, Split and a block's choice over edits close the page as ✓
   * does, saving its edits first: the write acts on the task as saved, so
   * it waits for the save and is dropped if the save fails. None is offered
   * on a repeating task, so no scope applies.
   */
  function commitThen(write: () => void) {
    if (!(task && canSave)) {
      return;
    }
    if (hasChanges) {
      commitUpdate(task, draft, "this").then(write, ignoreFailure);
      return;
    }
    onClose();
    write();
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
    canSave,
    commitThen,
    draft,
    hasChanges,
    requestDelete,
    save,
    savedTitle,
    arrangeChecklist,
    toggleDone,
    updateDraft,
  };
}
