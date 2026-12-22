import type {
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import type { ChecklistItem, TakenItem } from "@kompose/state/checklist";
import { takenItem, withItem, withoutItem } from "@kompose/state/checklist";
import { errorMessage } from "@kompose/state/errors";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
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
import { useQueryClient } from "@tanstack/react-query";
import type { Dispatch, SetStateAction } from "react";
import { useState } from "react";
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
  const queryClient = useQueryClient();
  const tasksQuery = useTasksQuery();
  const { createTask, deleteTask, updateTask, updateTaskOrAsk } =
    useTaskMutations();
  const askDeleteTask = useAskDeleteTask();
  const askFailedAdd = useAskFailedAdd();
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };
  const [movingItems, setMovingItems] = useState<
    (TakenItem & { wasSaved: boolean })[]
  >([]);
  const saved = task?.description ?? "";
  /**
   * `description` as it is saved: an item becoming a subtask stays on the
   * list until its subtask is in and, if it was saved, taken off the saved one.
   */
  const withMovingItems = (description: string) =>
    movingItems
      .filter(
        ({ item, wasSaved }) =>
          !wasSaved || withoutItem(saved, item.text) !== saved
      )
      .reduceRight(withItem, description);
  const written = {
    ...draft,
    description: withMovingItems(draft.description),
  };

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
  const hasChanges = task
    ? scopeDecisionFor(written, task).hasChanges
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

  /**
   * A checklist item becomes a subtask with its text, and `description` is
   * the list without it. Shown at once, but saved only once the subtask is
   * in: until then the item's text is nowhere else.
   */
  async function makeSubtask(
    { id }: Task,
    item: ChecklistItem,
    description: string
  ) {
    const moving = {
      ...takenItem(written.description, item),
      wasSaved: withoutItem(saved, item.text) !== saved,
    };
    setMovingItems((current) => [...current, moving]);
    updateDraft((current) => ({ ...current, description }));
    const error = await createTask
      .mutateAsync({
        failureMessage: null,
        parentTaskId: id,
        status: item.done ? "done" : "todo",
        title: item.text,
      })
      .then(
        () => null,
        (reason: Error) => reason
      );
    if (error) {
      updateDraft((current) => ({
        ...current,
        description: withItem(current.description, moving),
      }));
      Alert.alert(
        `Couldn't make “${item.text}” a subtask`,
        // One never saved is gone if the page was left without saving it.
        errorMessage(error) +
          (moving.wasSaved ? "\n\nIt's still on the checklist." : "")
      );
    } else {
      // As it is now: more can have been saved since, or the page left.
      const list =
        queryClient
          .getQueryData<Task[]>(TASKS_QUERY_KEY)
          ?.find((each) => each.id === id)?.description ?? "";
      const left = withoutItem(list, item.text);
      if (left !== list) {
        // A failure has shown its alert, and leaves ✓ to save it.
        await updateTask
          .mutateAsync({ id, scope: "this", task: { description: left } })
          .catch(() => undefined);
      }
    }
    setMovingItems((current) => current.filter((each) => each !== moving));
  }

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

  // On a saved task a tick or a reorder saves at once, as the Done circle
  // does. Over unsaved notes or items it waits for ✓ with them.
  function arrangeChecklist(description: string) {
    if (task && written.description === saved) {
      updateTask.mutate({
        id: task.id,
        scope: "this",
        task: { description: withMovingItems(description) },
      });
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
    makeSubtask: canNest
      ? (item: ChecklistItem, description: string) =>
          makeSubtask(task, item, description)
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
