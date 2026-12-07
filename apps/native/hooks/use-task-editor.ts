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
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  haveTaskTagIdsChanged,
  taskRecurrenceEquals,
} from "@kompose/state/task-recurrence";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Dispatch, SetStateAction } from "react";
import { Temporal } from "temporal-polyfill";
import { askDeleteTask, askScope } from "@/lib/scope-alert";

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

/**
 * The title to save: what the model read as the title when it read one,
 * else the title as typed, else the first link's title (or host).
 */
function resolvedTitle(draft: TaskDraft, read: ParsedTask | null): string {
  const title = (read ? read.title : draft.title).trim();
  const first = draft.links[0];
  if (title || !first) {
    return title;
  }
  return first.title ?? new URL(first.url).hostname;
}

/** The scope decision for saving `draft` over `task`, and whether it changed. */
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

/**
 * What the user has set by hand in the editor. Every other field follows the
 * task, or for a new task what the model reads in its title.
 */
export type TaskEdits = Partial<TaskDraft>;

/**
 * The fields `next` changed in `shown`: what one change in an editor touched.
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

/** The model's reading of a new task's title, from `useMagicTask`. */
export interface TitleReading {
  /** Titles and durations of the links read so far, by address. */
  linkMeta: Record<string, LinkMeta>;
  parse: MagicParse;
  resolve: () => Promise<ParsedTask | null>;
}

/**
 * `initial` with what the model read in the title ("call mom tomorrow at 4
 * for 30m"). The title itself stays as typed, so the field doesn't change
 * under the cursor; `resolvedTitle` is what gets saved.
 */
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

/**
 * The task editor's draft and what it can do with it. `task` is the task
 * being edited, or null for a new one, whose title `reading` reads for
 * dates, durations, repeats and tags. Every action that finishes the edit
 * calls `onClose`; see documents/mobile-task-editor.md.
 */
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
   * Called with a new task as it is sent, and with what the server makes
   * of it: one task, or every occurrence of one that repeats.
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
        alert: nextDraft.alert,
        description: nextDraft.description.trim() || null,
        dueDate: nextDraft.dueDate,
        durationMinutes: nextDraft.durationMinutes,
        links: nextDraft.links,
        recurrence: nextDraft.recurrence,
        startDate: nextDraft.startDate,
        startTime: nextDraft.startTime,
        tagIds: nextDraft.tagIds,
        title: resolvedTitle(nextDraft, null),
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

  function create(finalRead: ParsedTask | null) {
    const final = {
      ...withReading(initialDraft, finalRead, linkMeta),
      ...edits,
    };
    const created = createTask.mutateAsync({
      alert: final.alert,
      description: final.description.trim() || null,
      dueDate: final.dueDate,
      durationMinutes: final.durationMinutes,
      isException: false,
      links: final.links,
      recurrence: final.recurrence,
      seriesMasterId: null,
      startDate: final.startDate,
      startTime: final.startTime,
      status: "todo",
      tagIds: final.tagIds,
      title: resolvedTitle(final, finalRead),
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

  /**
   * A checklist item ticked or dragged to another place, as the notes text
   * it leaves. On a saved task it saves at once, as the Done circle does:
   * ticking an item is doing the task and putting the items in order is
   * planning it, neither is editing it, and Back shouldn't ask to discard
   * them. Over unsaved notes or items it waits for ✓ with them.
   */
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
