import type {
  LinkMeta,
  TaskAlert,
  TaskRecurrence,
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  dedupeLinks,
  getLinkDurationMinutes,
} from "@kompose/state/link-meta-utils";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  haveTaskTagIdsChanged,
  taskRecurrenceEquals,
} from "@kompose/state/task-recurrence";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Dispatch, SetStateAction } from "react";
import { Temporal } from "temporal-polyfill";
import { askDeleteTask, askTaskSaveScope } from "@/lib/scope-alert";

export interface TaskDraft {
  /** The task's own alert; null for the one Settings gives. */
  alert: TaskAlert | null;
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
  given: Pick<TaskDraft, "dueDate" | "startDate" | "startTime" | "tagIds">
): TaskDraft {
  return {
    ...given,
    alert: null,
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
    alert: task.alert,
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

function resolvedTitle(draft: TaskDraft, read: ParsedTask | null): string {
  const title = (read ? read.title : draft.title).trim();
  const first = draft.links[0];
  if (title || !first) {
    return title;
  }
  return first.title ?? new URL(first.url).hostname;
}

function writtenFields(draft: TaskDraft, read: ParsedTask | null) {
  return {
    alert: draft.alert,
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
  const hasCoreFieldChanges =
    draft.alert !== task.alert ||
    haveTaskCoreFieldsChanged({ next: draft, previous: task });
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

/** The title stays as typed, so the field doesn't change under the cursor. */
function withReading(
  initial: TaskDraft,
  read: ParsedTask | null,
  linkMeta: Record<string, LinkMeta>
): TaskDraft {
  if (!read) {
    return initial;
  }
  const links = read.links.map(
    (url): LinkMeta =>
      linkMeta[url] ?? {
        fetchedAt: new Date().toISOString(),
        provider: "unknown",
        url,
      }
  );
  const linkMinutes = links[0] ? getLinkDurationMinutes(links[0]) : null;
  return {
    ...initial,
    description: read.description ?? initial.description,
    dueDate: read.dueDate ?? initial.dueDate,
    durationMinutes:
      read.durationMinutes ?? linkMinutes ?? initial.durationMinutes,
    links: dedupeLinks([...initial.links, ...links]),
    recurrence: read.recurrence ?? initial.recurrence,
    startDate: read.startDate ?? initial.startDate,
    startTime: read.startTime ?? initial.startTime,
    tagIds: [
      ...new Set([...initial.tagIds, ...read.tags.map((tag) => tag.id)]),
    ],
  };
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
      // Only what this change touched becomes the user's own.
      return { ...current, ...changedFields(shown, next) };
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
    updateTask.mutate({
      id: target.id,
      scope,
      task: {
        ...(statusChanged ? { status: nextDraft.status } : {}),
        ...writtenFields(nextDraft, null),
      },
    });
    onClose();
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
      updateTask.mutate({ id: task.id, scope: "this", task: { status } });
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
    canSave,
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
