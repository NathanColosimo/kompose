import type {
  LinkMeta,
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist, writeChecklist } from "@kompose/state/checklist";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import type {
  TaskQuestion,
  TaskUpdateVariables,
} from "@kompose/state/hooks/use-tasks";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  canHaveSubtasks,
  parentLeftBy,
  parentOf,
} from "@kompose/state/subtasks";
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
import React from "react";
import { Temporal } from "temporal-polyfill";
import {
  askTaskQuestion,
  askTaskSaveScope,
  useAskDeleteTask,
} from "@/lib/scope-alert";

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

/** A checklist item put back at the place it had. */
function withItemAt(
  description: string,
  { index, item }: { index: number; item: ChecklistItem }
): string {
  const { items, notes } = readChecklist(description);
  return writeChecklist(items.toSpliced(index, 0, item), notes);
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
  const {
    createTask,
    deleteTask,
    makeSubtaskFromItem,
    tasksQuery,
    updateTask,
    updateTaskOrAsk,
  } = useTasks();
  const askDeleteTask = useAskDeleteTask();
  // Items being made into subtasks: out of the draft, not yet out of the
  // saved notes.
  const [converting, setConverting] = React.useState<
    { index: number; item: ChecklistItem }[]
  >([]);
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };

  const tasks = tasksQuery.data ?? [];
  const parent = task && parentOf(tasks, task);
  const hasSubtasks = task
    ? tasks.some((other) => other.parentTaskId === task.id)
    : false;
  // A subtask's dates stay inside its parent's; the server refuses too.
  const parentLeft = task && parentLeftBy(tasks, task.id, draft);
  // Repeating and subtasks rule each other out, in the draft as when saved.
  const canRepeat =
    (parent === null && !hasSubtasks) || draft.recurrence !== null;
  const canNest = task !== null && canHaveSubtasks(task) && !draft.recurrence;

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
      !parentLeft
  );
  const hasChanges = task
    ? scopeDecisionFor(draft, task).hasChanges
    : JSON.stringify({ ...initialDraft, ...edits }) !==
      JSON.stringify(initialDraft);

  /**
   * Finishing a task with open subtasks asks first whether to finish them
   * too; the page stays open on Cancel.
   */
  function send(update: TaskUpdateVariables) {
    const askThenClose = (question: TaskQuestion) =>
      askTaskQuestion(question, (flags) => {
        updateTask.mutate({ ...question.update, ...flags });
        onClose();
      });
    if (updateTaskOrAsk(update, askThenClose)) {
      onClose();
    }
  }

  function commitUpdate(
    target: TaskSelectDecoded,
    nextDraft: TaskDraft,
    scope: UpdateScope
  ) {
    // The status goes on this occurrence alone; the server keeps it when a
    // "following" save also changes the series.
    const statusChanged = nextDraft.status !== target.status;
    // An item still being made into a subtask is saved with the rest: its
    // create may fail, and once it succeeds `makeSubtaskFromItem` takes it
    // out of what this saves.
    const description = converting.reduce(withItemAt, nextDraft.description);
    send({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        ...writtenFields({ ...nextDraft, description }, null),
      },
    });
  }

  function saveOver(target: TaskSelectDecoded, nextDraft: TaskDraft) {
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

  function toggleDone() {
    if (!task) {
      return;
    }
    const status = draft.status === "done" ? "todo" : "done";
    if (!hasChanges) {
      send({ id: task.id, scope: "this", task: { status } });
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

  /**
   * The item has left the draft; it leaves the saved notes once the subtask
   * exists (`makeSubtaskFromItem`). A failed create, whose alert has shown,
   * puts it back in the draft where it was.
   */
  function makeSubtask(item: ChecklistItem, index: number) {
    if (!task) {
      return;
    }
    const conversion = { index, item };
    setConverting((current) =>
      [...current, conversion].sort((a, b) => a.index - b.index)
    );
    makeSubtaskFromItem(task.id, item).then((made) => {
      setConverting((current) => current.filter((each) => each !== conversion));
      if (!made) {
        updateDraft((current) => ({
          ...current,
          description: withItemAt(current.description, conversion),
        }));
      }
    });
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
    makeSubtask,
    parent,
    parentLeft,
    requestDelete,
    save,
    savedTitle,
    arrangeChecklist,
    toggleDone,
    updateDraft,
  };
}
