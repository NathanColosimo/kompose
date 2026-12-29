import type {
  ChecklistItem,
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { changedFields as changedTaskFields } from "@kompose/api/routers/task/series";
import { sameItems, savesAtOnce } from "@kompose/state/checklist";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { webAddress } from "@kompose/state/link-meta-utils";
import { outsideParent } from "@kompose/state/subtasks";
import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  editedFields,
  newTaskValues,
  resolvedTitle,
  withReading,
} from "@kompose/state/task-reading";
import { scopeToAsk } from "@kompose/state/task-recurrence";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Dispatch, SetStateAction } from "react";
import { Temporal } from "temporal-polyfill";
import { askTaskSaveScope, useAskDeleteTask } from "@/lib/scope-alert";

export interface TaskDraft extends TaskFormValues {
  status: Task["status"];
}

export function newTaskDraft(
  given: Pick<TaskDraft, "dueDate" | "startDate" | "startTime" | "tagIds">
): TaskDraft {
  return {
    ...newTaskValues(),
    ...given,
    status: "todo",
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

/** `typed` is the text in "Add a link". */
export function withTypedLink(draft: TaskDraft, typed: string): TaskDraft {
  const url = webAddress(typed);
  if (!url || draft.links.some((link) => link.url === url)) {
    return draft;
  }
  const fetchedAt = new Date().toISOString();
  return {
    ...draft,
    links: [...draft.links, { fetchedAt, provider: "unknown", url }],
  };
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
  typedLink = "",
}: {
  editsState: [TaskEdits, Dispatch<SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  onClose: () => void;
  /** `created` resolves to the task, the first of one that repeats. */
  onCreate?: (
    task: Pick<TaskDraft, "recurrence" | "startDate" | "startTime" | "tagIds">,
    created: Promise<Task[]>
  ) => void;
  /** The task's parent; for a new task, the one it's added to. */
  parentTaskId?: string | null;
  reading: TitleReading | null;
  task: Task | null;
  /** The text in "Add a link", saved or asked about if it's an address. */
  typedLink?: string;
}) {
  const tasksQuery = useTasksQuery();
  const { createTask, deleteTask, updateTask, updateTaskOrAsk } =
    useTaskMutations();
  const askDeleteTask = useAskDeleteTask();
  const read = reading?.parse.task ?? null;
  const linkMeta = reading?.linkMeta ?? {};
  const untouched = withReading(initialDraft, read, linkMeta);
  const draft = { ...untouched, ...edits };
  const written = withTypedLink(draft, typedLink);

  const tasks = tasksQuery.data ?? [];
  const parent = tasks.find((other) => other.id === parentTaskId);
  const scheduleError = parent
    ? outsideParent({ ...draft, blocks: task?.blocks ?? [] }, parent)
    : null;
  // Subtasks are one level deep, and neither they, their parent nor a task
  // with blocks repeats.
  const canNest =
    task !== null &&
    !(task.parentTaskId || task.seriesMasterId || draft.recurrence);
  const canRepeat = !(
    parent ||
    task?.blocks.length ||
    tasks.some((other) => other.parentTaskId === task?.id)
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
      // Only what this change touched becomes the user's own. A saved task's
      // value put back as it was, also the tags in another order, is no edit.
      return task
        ? changedTaskFields(untouched, next)
        : { ...current, ...changedFields(shown, next) };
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
    ? Object.keys(editedFields(task, written)).length > 0
    : JSON.stringify(
        withTypedLink({ ...initialDraft, ...edits }, typedLink)
      ) !== JSON.stringify(initialDraft);

  function saveOver(target: Task, nextDraft: TaskDraft) {
    const changes = editedFields(target, nextDraft);
    function commit(scope: UpdateScope) {
      // The status goes on this occurrence alone; the server keeps it when a
      // "following" save also changes the series.
      // A question it has to ask first (`TaskQuestionAlerts`) outlives the page.
      updateTaskOrAsk({ id: target.id, scope, task: changes });
      onClose();
    }
    if (scopeToAsk(target, changes)) {
      askTaskSaveScope(commit);
    } else {
      commit("this");
    }
  }

  function create(finalRead: ParsedTask | null) {
    const final = withTypedLink(
      { ...withReading(initialDraft, finalRead, linkMeta), ...edits },
      typedLink
    );
    const created = createTask.mutateAsync({
      ...final,
      description: final.description.trim() || null,
      parentTaskId,
      status: "todo",
      title: resolvedTitle(final, finalRead),
    });
    // A failed add has shown its alert (`useTaskMutations`).
    created.catch(() => undefined);
    onCreate?.(final, created);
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

  function arrangeChecklist(checklist: ChecklistItem[]) {
    if (task && savesAtOnce(task, draft.checklist, checklist)) {
      updateTask
        .mutateAsync({ id: task.id, scope: "this", task: { checklist } })
        // A refused save has shown its alert (`useTaskMutations`).
        .catch(() => undefined)
        // It's an edit no more, so the list follows the task again. Not
        // before: `task` has it a render later than here. And not in
        // `mutate`'s own callback, which a page built again meanwhile
        // (`useKeptState`) would never get.
        .then(() =>
          setEdits(({ checklist: sent, ...rest }) =>
            sent && !sameItems(sent, checklist)
              ? { ...rest, checklist: sent }
              : rest
          )
        );
    }
    updateDraft((current) => ({ ...current, checklist }));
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
    asksForScope:
      task !== null && scopeToAsk(task, editedFields(task, written)) !== null,
    canNest,
    canRepeat,
    canSave,
    deleteTask: deleteTask.mutate,
    draft,
    hasChanges,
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
