import type {
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { ChecklistItem } from "@kompose/state/checklist";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { webAddress } from "@kompose/state/link-meta-utils";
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
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import { askTaskSaveScope, useAskDeleteTask } from "@/lib/scope-alert";

export interface TaskDraft extends TaskFormValues {
  status: "todo" | "in_progress" | "done";
  /** The text in "Add a link". */
  typedLink: string;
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
    typedLink: "",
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
    typedLink: "",
  };
}

/** The draft's links and, once it is an address, the one being typed. */
export function linksWithTyped({ links, typedLink }: TaskDraft): LinkMeta[] {
  const url = webAddress(typedLink);
  if (url === null || links.some((link) => link.url === url)) {
    return links;
  }
  return [
    ...links,
    { fetchedAt: new Date().toISOString(), provider: "unknown", url },
  ];
}

function writtenFields(draft: TaskDraft, read: ParsedTask | null) {
  return {
    description: draft.description.trim() || null,
    dueDate: draft.dueDate,
    durationMinutes: draft.durationMinutes,
    links: linksWithTyped(draft),
    recurrence: draft.recurrence,
    startDate: draft.startDate,
    startTime: draft.startTime,
    tagIds: draft.tagIds,
    title: resolvedTitle(draft, read),
  };
}

/** What's in "Add a link" and is no address, so it can't be saved. */
const strayLinkText = ({ typedLink }: TaskDraft) =>
  webAddress(typedLink) === null ? typedLink.trim() : "";

function scopeDecisionFor(draft: TaskDraft, task: Task) {
  const hasCoreFieldChanges = haveTaskCoreFieldsChanged({
    next: draft,
    previous: task,
  });
  const previousTagIds = task.tags.map((tag) => tag.id);
  const hasChanges =
    hasCoreFieldChanges ||
    JSON.stringify(task.links ?? []) !==
      JSON.stringify(linksWithTyped(draft)) ||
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
  parentTaskId = null,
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
    created: Promise<Task[]>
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
  const isEdited = task
    ? scopeDecisionFor(draft, task).hasChanges
    : JSON.stringify({ ...initialDraft, ...edits }) !==
      JSON.stringify(initialDraft);
  const strayText = strayLinkText(draft);

  function askAboutStrayText(saveWithout: () => void) {
    if (!strayText) {
      saveWithout();
      return;
    }
    Alert.alert(
      `“${strayText}” isn't a web address`,
      "It can't be saved as a link.",
      [
        { style: "cancel", text: "Keep editing" },
        { onPress: saveWithout, text: "Save without it" },
      ]
    );
  }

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
    const created = createTask.mutateAsync({
      ...writtenFields(final, finalRead),
      isException: false,
      parentTaskId,
      seriesMasterId: null,
      status: "todo",
    });
    // A failed add has shown its alert (`useTaskMutations`).
    created.catch(() => undefined);
    onCreate?.(final, created);
  }

  function save() {
    if (canSave) {
      askAboutStrayText(saveWritten);
    }
  }

  function saveWritten() {
    if (task && isEdited) {
      saveOver(task, draft);
      return;
    }
    onClose();
    if (task) {
      return;
    }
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
    askAboutStrayText(() => {
      if (!isEdited) {
        updateTaskOrAsk({ id: task.id, scope: "this", task: { status } });
        onClose();
        return;
      }
      if (canSave) {
        saveOver(task, { ...draft, status });
      }
    });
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
    hasChanges: isEdited || strayText !== "",
    /** A checklist item becomes a subtask with its text. */
    makeSubtask: canNest
      ? (item: ChecklistItem) =>
          createTask.mutate({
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
