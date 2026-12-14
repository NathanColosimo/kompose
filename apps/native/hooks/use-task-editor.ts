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
import { outsideParent, scheduleProblem } from "@kompose/state/subtasks";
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
import { useEffect, useRef } from "react";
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
  parentTaskId,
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
  /** The task's parent; for a new task, the one it's added to. */
  parentTaskId: string | null;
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
  // On a task's page, the only create is a checklist item being made into a
  // subtask: out of the draft, and not yet out of the saved notes, which a
  // save meanwhile would overwrite.
  const converting = task !== null && createTask.isPending;
  // A new subtask's ✓ waiting for the title's reading. A second ✓ waits
  // with it; changing the draft or leaving the page drops it.
  const waiting = useRef<object | null>(null);
  useEffect(
    () => () => {
      waiting.current = null;
    },
    []
  );
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };

  const tasks = tasksQuery.data ?? [];
  const parent = tasks.find((other) => other.id === parentTaskId) ?? null;
  const hasSubtasks = task
    ? tasks.some((other) => other.parentTaskId === task.id)
    : false;
  // Dates the server would refuse for the subtask rules.
  let scheduleError: string | null = null;
  if (task) {
    scheduleError = scheduleProblem(tasks, task.id, draft);
  } else if (parent) {
    scheduleError = outsideParent(draft, parent);
  }
  // Repeating and subtasks rule each other out, in the draft as when saved.
  const canRepeat =
    (parent === null && !hasSubtasks) || draft.recurrence !== null;
  // Subtasks are one level deep, and a repeating task can't have any.
  const canNest =
    task?.parentTaskId === null &&
    task.seriesMasterId === null &&
    !draft.recurrence;

  function updateDraft(updater: (previous: TaskDraft) => TaskDraft) {
    waiting.current = null;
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
      !scheduleError &&
      !converting
  );
  const hasChanges = task
    ? scopeDecisionFor(draft, task).hasChanges
    : JSON.stringify({ ...initialDraft, ...edits }) !==
      JSON.stringify(initialDraft);

  /**
   * Sends `update` once its questions (`questionBeforeUpdate`) are answered,
   * one after another, then closes; the page stays open on Cancel.
   */
  function send(update: TaskUpdateVariables) {
    const askThenSend = (question: TaskQuestion) =>
      askTaskQuestion(question, (flags) =>
        send({ ...question.update, ...flags })
      );
    if (updateTaskOrAsk(update, askThenSend)) {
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
    send({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        ...writtenFields(nextDraft, null),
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
    if (parent && outsideParent(final, parent)) {
      return false;
    }
    const created = createTask.mutateAsync({
      ...writtenFields(final, finalRead),
      isException: false,
      parentTaskId,
      seriesMasterId: null,
      status: "todo",
    });
    // A failed add has shown its alert (`useTasks`).
    created.catch(() => undefined);
    onCreate?.(final, created);
    return true;
  }

  function save() {
    if (!canSave) {
      return;
    }
    if (task) {
      saveOver(task, draft);
      return;
    }
    if (!reading || reading.parse.status === "done") {
      onClose();
      create(read);
      return;
    }
    // ✓ can beat the model's first load; wait for its reading of the title.
    if (!parent) {
      onClose();
      reading.resolve().then(create);
      return;
    }
    // A subtask's page stays open until then: the reading can move it out
    // of the parent's dates, and the page then says so.
    if (waiting.current) {
      return;
    }
    const mine = {};
    waiting.current = mine;
    reading.resolve().then((finalRead) => {
      if (waiting.current !== mine) {
        return;
      }
      waiting.current = null;
      if (create(finalRead)) {
        onClose();
      }
    });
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
   * exists (`makeSubtaskFromItem`), and ✓ waits for that. A failed create,
   * whose alert has shown, puts it back in the draft where it was. One at a
   * time, so a line goes back to the place it left: false, and the line
   * stays, while another is being made.
   */
  function makeSubtask(item: ChecklistItem, index: number): boolean {
    if (!task || converting) {
      return false;
    }
    makeSubtaskFromItem(task.id, item).then((made) => {
      if (!made) {
        updateDraft((current) => {
          const { items, notes } = readChecklist(current.description);
          return {
            ...current,
            description: writeChecklist(items.toSpliced(index, 0, item), notes),
          };
        });
      }
    });
    return true;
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
