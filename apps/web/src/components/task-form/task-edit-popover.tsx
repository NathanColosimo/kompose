"use client";

import type {
  DeleteScope,
  LinkMeta,
  Task,
  TaskChanges,
  TaskRecurrence,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { moveSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  subtasksAtomFamily,
  taskAtomFamily,
} from "@kompose/state/atoms/kept-rows";
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist, withNotes } from "@kompose/state/checklist";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { keepUnchanged } from "@kompose/state/keep-unchanged";
import {
  dedupeLinks,
  getLinkDurationMinutes,
  getLinkWordCount,
  getProviderLabel,
  URL_REGEX,
} from "@kompose/state/link-meta-utils";
import {
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { outsideParent } from "@kompose/state/subtasks";
import { editedFields, writtenFields } from "@kompose/state/task-edits";
import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  resolvedTitle,
  TASK_TITLE_EXAMPLE,
  withReading,
} from "@kompose/state/task-reading";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  haveTaskTagIdsChanged,
  resolveTaskRecurrenceForEditor,
  taskRecurrenceEquals,
} from "@kompose/state/task-recurrence";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  AlignLeft,
  CalendarCheck,
  CircleDashed,
  Clock,
  Link2,
  Loader2,
  Repeat,
  SlidersHorizontal,
  Tag,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import type { ReactElement, ReactNode, Ref, RefObject } from "react";
import {
  useCallback,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { FieldPathValue, UseFormReturn } from "react-hook-form";
import { useForm, useWatch } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import {
  PreviewBadge,
  ReadChips,
} from "@/components/command-bar/command-bar-create-task";
import { DatePicker } from "@/components/date-picker";
import {
  EditorActions,
  EditorDeleteButton,
  EditorRow,
  FIELD,
  MARK,
} from "@/components/editor-row";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { TagPicker } from "@/components/tags/tag-picker";
import { TitleField } from "@/components/title-field";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DurationPicker } from "@/components/ui/duration-picker";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { TimePicker } from "@/components/ui/time-picker";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import { useEditorPlace } from "@/hooks/use-editor-place";
import { useMountEffect } from "@/hooks/use-mount-effect";
import {
  dropRowsAtom,
  isStill,
  keepRowsAtom,
  restartWaitAtom,
  useToggleDone,
} from "@/hooks/use-toggle-done";
import { rowsOf } from "@/lib/one-line-field";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../calendar/event-creation/create-form-shared";
import { RecurrenceEditor } from "./recurrence-editor";
import { TaskChecklist } from "./task-checklist";
import { TaskDeleteQuestion } from "./task-delete-question";
import { EMPTY_TASK_FORM_VALUES, taskReadingAfterEdits } from "./task-reading";
import {
  SubtaskParentLink,
  TaskSubtasks,
  useNewSubtask,
} from "./task-subtasks";
import { useSyncedFields } from "./use-synced-fields";

interface TaskEditPopoverProps {
  children: ReactElement;
  surface: "calendar" | "sidebar";
  task: Task;
}

function buildTaskCreateValues(
  initialValues: Partial<TaskFormValues>
): TaskFormValues {
  const initialDuration = initialValues.durationMinutes;
  return {
    ...EMPTY_TASK_FORM_VALUES,
    ...initialValues,
    durationMinutes:
      typeof initialDuration === "number" && initialDuration > 0
        ? Math.round(initialDuration)
        : EMPTY_TASK_FORM_VALUES.durationMinutes,
  };
}

function buildTaskEditValues(
  task: Task,
  recurrence: TaskRecurrence | null
): TaskFormValues {
  return {
    description: task.description ?? "",
    dueDate: task.dueDate ?? null,
    durationMinutes: task.durationMinutes ?? 30,
    links: task.links ?? [],
    recurrence,
    startDate: task.startDate ?? null,
    startTime: task.startTime ?? null,
    tagIds: task.tags.map((tag) => tag.id),
    title: task.title ?? "",
  };
}

function getSharedFieldsFromTaskValues(
  values: TaskFormValues
): CalendarCreateSharedFields {
  return {
    description: values.description,
    durationMinutes:
      Number.isFinite(values.durationMinutes) && values.durationMinutes > 0
        ? Math.round(values.durationMinutes)
        : 30,
    startDate: values.startDate ? temporalToPickerDate(values.startDate) : null,
    startTime: values.startTime
      ? `${String(values.startTime.hour).padStart(2, "0")}:${String(
          values.startTime.minute
        ).padStart(2, "0")}`
      : "",
    title: values.title,
  };
}

/** See documents/task-popover.md for Save/Cancel and creation-popover behavior. */
export function TaskEditPopover({
  task,
  children,
  surface,
}: TaskEditPopoverProps) {
  const [open, setOpen] = useState(false);
  const [openRequest, setOpenRequest] = useAtom(commandBarTaskOpenRequestAtom);
  const matchesOpenRequest =
    openRequest?.taskId === task.id && openRequest.target === surface;

  // The task's parent or one of its subtasks, opened from this editor and
  // shown over the task's own form, which keeps its unsaved edits underneath.
  const [overId, setOverId] = useState<string | null>(null);
  // Every row and block has an editor, so a closed one reads no more of the
  // list than this: it would be drawn again whenever any task changed.
  const over = useAtomValue(taskAtomFamily(overId ?? ""));

  const handleCancel = useCallback(() => {
    setOpen(false);
    setOverId(null);
  }, []);
  // Each form on show or underneath says whether it has unsaved changes.
  const taskChangedRef = useRef<(() => boolean) | null>(null);
  const overChangedRef = useRef<(() => boolean) | null>(null);
  const { isAsking, leave, onLeave, question } = useDiscardQuestion({
    discard: handleCancel,
    hasChanges: () =>
      [taskChangedRef, overChangedRef].some((ref) => ref.current?.()),
  });
  const leaveOver = (id: string) =>
    leave({
      discard: () => showTask(id),
      hasChanges: () => overChangedRef.current?.(),
    });
  const contentRef = useRef<HTMLDivElement>(null);
  // One form takes another's place. The focus would go with the old one, and
  // the next letters would be the calendar's shortcuts.
  const showTask = (id: string) => {
    contentRef.current?.focus();
    setOverId(id === task.id ? null : id);
  };
  const triggerRef = useRef<HTMLElement | null>(null);
  const { block, content } = useEditorPlace(
    open,
    // The whole row or block, with its checkbox.
    () =>
      triggerRef.current?.closest("[data-slot=context-menu-trigger]") ?? null
  );
  // Radix types the trigger as a button; the child here can be any element.
  const setTrigger = useCallback((element: HTMLElement | null) => {
    triggerRef.current = element;
  }, []);
  const handleOpenAutoFocus = useCallback(
    (event: Event) => {
      // Focus moves into the editor, so Tab reaches its fields, but not to
      // the title: there Backspace would edit it instead of deleting the task.
      event.preventDefault();
      contentRef.current?.focus();
      // The button is in a popover of its own, and names that one's content.
      contentRef.current?.setAttribute(
        "id",
        triggerRef.current?.getAttribute("aria-controls") ?? ""
      );
      if (!(matchesOpenRequest && openRequest)) {
        return;
      }
      // Opened from search, the task can be scrolled out of its list or
      // the calendar's hours.
      triggerRef.current?.scrollIntoView({
        block: "center",
        inline: "nearest",
      });

      setOpen(true);
      setOpenRequest((currentRequest) =>
        currentRequest?.requestId === openRequest.requestId
          ? null
          : currentRequest
      );
    },
    [matchesOpenRequest, openRequest, setOpenRequest]
  );

  return (
    <Popover open={open || matchesOpenRequest}>
      {/* The button has its own: Radix builds it anew whenever an anchor comes
          or goes beside it, and the list's Tab stop goes with it. */}
      <Popover
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setOpen(true);
          }
        }}
        open={open || matchesOpenRequest}
      >
        <PopoverTrigger asChild ref={setTrigger}>
          {children}
        </PopoverTrigger>
      </Popover>
      {/* Where its row was, as a row can move under an open editor. */}
      {block ? (
        <PopoverAnchor
          virtualRef={{ current: { getBoundingClientRect: () => block } }}
        />
      ) : null}
      <PopoverContent
        {...content}
        className="max-h-(--radix-popover-content-available-height) w-100 max-w-(--radix-popover-content-available-width) scroll-pb-16 space-y-3 overflow-y-auto p-4"
        data-editor=""
        // As Radix does for a button in the editor's own popover, but without
        // scrolling to it.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (document.activeElement === document.body) {
            triggerRef.current?.focus({ preventScroll: true });
          }
        }}
        // React would bubble it to the task's own menu (`TaskActionMenu`),
        // the editor's parent in React's tree; the browser's menu stays.
        onContextMenu={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          // Back to the form underneath, if any.
          if (over) {
            leaveOver(task.id);
          } else {
            leave();
          }
        }}
        onInteractOutside={onLeave}
        onOpenAutoFocus={handleOpenAutoFocus}
        ref={contentRef}
        // A smaller window leaves the row's old place outside it.
        sticky="always"
      >
        <TaskEditForm
          editorRef={contentRef}
          hasChangesRef={taskChangedRef}
          hidden={over !== undefined}
          key={task.id}
          onClose={handleCancel}
          onShowTask={showTask}
          open={open && !over && !isAsking}
          task={task}
        />
        {over ? (
          <TaskEditForm
            editorRef={contentRef}
            hasChangesRef={overChangedRef}
            key={over.id}
            onClose={() => showTask(task.id)}
            onShowTask={leaveOver}
            open={open && !isAsking}
            task={over}
          />
        ) : null}
        {question}
      </PopoverContent>
    </Popover>
  );
}

/** Edits a task: Save, Mark done and Delete, with the scope question for a series. */
function TaskEditForm({
  editorRef,
  hasChangesRef,
  hidden,
  task: initialTask,
  onClose,
  onShowTask,
  open,
}: {
  task: Task;
  hasChangesRef: Ref<() => boolean>;
  /** Another form is shown over it. */
  hidden?: boolean;
  onClose: () => void;
  /** Show a subtask, or the parent, in the editor. */
  onShowTask: (taskId: string) => void;
  editorRef: RefObject<HTMLDivElement | null>;
  /** Open and shown, so its keys work. */
  open: boolean;
}) {
  // The editor is part of its block or row, and would leave with it when
  // another device ticks the task.
  useKeepGridLayout();
  const keepRows = useSetAtom(keepRowsAtom);
  const restartWait = useSetAtom(restartWaitAtom);
  const dropRows = useSetAtom(dropRowsAtom);
  useMountEffect(() => {
    keepRows(initialTask.id);
    return restartWait;
  });
  const committed = useRef(false);
  const tasksQuery = useTasksQuery();
  const {
    createTask,
    deleteTask,
    reorderSubtasks,
    updateTask,
    updateTaskOrAsk,
  } = useTaskMutations();
  const toggleDone = useToggleDone();
  // The grid pins the trigger's layout while editing. Checklist saves and
  // schedule changes still need the latest task.
  const task = useAtomValue(taskAtomFamily(initialTask.id)) ?? initialTask;
  const [isDeleting, setIsDeleting] = useState(false);
  /** On another device. Deleted here, the editor only closes. */
  const isDeleted =
    !isDeleting &&
    tasksQuery.data !== undefined &&
    tasksQuery.data.every(({ id }) => id !== task.id);
  const parent = tasksQuery.data?.find(
    (other) => other.id === task.parentTaskId
  );
  const subtasks = useAtomValue(subtasksAtomFamily(task.id));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagScopeDialog, setShowTagScopeDialog] = useState(false);
  const [tagScope, setTagScope] = useState<UpdateScope>("this");
  /** Mark done waiting on the scope dialog for the edits saved with it. */
  const pendingStatusRef = useRef<"done" | "todo" | null>(null);
  // Neither question is asked about a task that's gone.
  const isAsking = !isDeleted && (showDeleteConfirm || showTagScopeDialog);
  const askScope = useCallback((defaultScope: UpdateScope) => {
    setTagScope(defaultScope);
    setShowTagScopeDialog(true);
  }, []);
  const isRecurring = task.seriesMasterId !== null;
  // Shared with iOS, so both compare edits against the same pattern.
  const resolvedRecurrence = useMemo(
    () => resolveTaskRecurrenceForEditor(task, tasksQuery.data ?? []),
    [task, tasksQuery.data]
  );

  /** The delete question came from Backspace, not from the trash icon. */
  const deleteFromKeyRef = useRef(false);

  const confirmDelete = useCallback(
    (scope: DeleteScope) => {
      if (committed.current) {
        return;
      }
      committed.current = true;
      setIsDeleting(true);
      onClose();
      deleteTask.mutate({ id: task.id, offersUndo: true, scope });
    },
    [deleteTask, onClose, task]
  );

  // Delete hotkey - only active when popover is open, skips text inputs
  // Uses "backspace" for Mac compatibility (Mac's delete key = backspace)
  useHotkeys(
    "backspace, delete",
    (e) => {
      const target = e.target as HTMLElement;
      const tagName = target.tagName.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target.closest("[data-checklist]")
      ) {
        return;
      }
      e.preventDefault();
      deleteFromKeyRef.current = true;
      setShowDeleteConfirm(true);
    },
    // Not behind a dialog over the editor, where it would delete the task
    // out from under the question being asked.
    { enabled: open && !isDeleted && !isAsking },
    [isAsking, isDeleted, open]
  );

  const saved = useMemo(
    // Saved as new, an occurrence would start a second series.
    () => buildTaskEditValues(task, isDeleted ? null : resolvedRecurrence),
    [isDeleted, resolvedRecurrence, task]
  );
  const form = useForm<TaskFormValues>({ defaultValues: saved });
  const formRef = useRef<HTMLFormElement>(null);
  const { control, setValue, handleSubmit, getValues } = form;

  useSyncedFields(saved, form);

  // Against the task as it is now, not as it opened: a move or a tick made
  // here is already saved, and an edit put back is no change.
  useImperativeHandle(hasChangesRef, () => () => {
    const values = getValues();
    if (newSubtask.typed.trim() || formRef.current?.link.value.trim()) {
      return true;
    }
    return (
      keepUnchanged(saved, values) !== saved &&
      (haveTaskCoreFieldsChanged({ next: values, previous: task }) ||
        JSON.stringify(values.links) !== JSON.stringify(task.links) ||
        !taskRecurrenceEquals(resolvedRecurrence, values.recurrence) ||
        haveTaskTagIdsChanged(
          task.tags.map((tag) => tag.id),
          values.tagIds
        ))
    );
  });

  const startDate = useWatch({ control, name: "startDate" });
  const dueDate = useWatch({ control, name: "dueDate" });
  const recurrence = useWatch({ control, name: "recurrence" });
  const datesError = parent
    ? outsideParent({ dueDate, startDate }, parent)
    : null;
  const saveBlocked = Boolean(recurrence && !startDate) || datesError !== null;
  // Whether it repeated when the Repeat panel opened, until that closes. If
  // Subtasks left at a pick, the editor would shrink behind the panel.
  const [repeatedBefore, setRepeatedBefore] = useState<boolean | null>(null);
  const newSubtask = useNewSubtask(task, { dueDate, startDate });
  const newSubtaskRef = useRef<HTMLInputElement>(null);
  // One level deep, and a repeating task has no subtasks.
  const canHaveSubtasks = !(
    task.parentTaskId ||
    isRecurring ||
    (repeatedBefore ?? recurrence)
  );

  /** Save the edits, plus any status change, and close immediately. */
  const commitUpdate = useCallback(
    (
      values: TaskFormValues,
      scope: UpdateScope,
      extra: Partial<TaskChanges> = {}
    ) => {
      if (committed.current) {
        return;
      }
      committed.current = true;
      if (isDeleted) {
        const fields = writtenFields(values, null);
        const id = uuidv7();
        dropRows(task.id);
        createTask.mutate({
          ...fields,
          id,
          parentTaskId: parent?.id,
          status: task.status,
        });
        const subtaskIds = subtasks.map((subtask) => {
          const subtaskId = uuidv7();
          createTask.mutate({
            ...buildTaskEditValues(subtask, null),
            ...moveSubtaskInsideParent(subtask, fields),
            description: subtask.description,
            id: subtaskId,
            parentTaskId: id,
            status: subtask.status,
          });
          return subtaskId;
        });
        if (subtaskIds.length > 0) {
          reorderSubtasks.mutate({ parentTaskId: id, subtaskIds });
        }
        newSubtask.add(id);
      } else {
        const edited = editedFields(saved, values);
        if (scope === "following" && edited.task.recurrence !== undefined) {
          // It's made anew, and its old row would stay next to the new one.
          dropRows(task.id);
        }
        updateTaskOrAsk({
          ...edited,
          id: task.id,
          offersUndo: extra.status !== undefined,
          scope,
          task: { ...edited.task, ...extra },
        });
        newSubtask.add();
      }
      onClose();
    },
    [
      createTask,
      dropRows,
      isDeleted,
      newSubtask,
      onClose,
      parent?.id,
      reorderSubtasks,
      saved,
      subtasks,
      task,
      updateTaskOrAsk,
    ]
  );

  /** Whether saving `values` needs the scope dialog, or which scope it uses. */
  const scopeDecisionFor = useCallback(
    (values: TaskFormValues) =>
      getTaskUpdateScopeDecision({
        hasCoreFieldChanges: haveTaskCoreFieldsChanged({
          next: {
            description: values.description,
            dueDate: values.dueDate,
            durationMinutes: values.durationMinutes,
            startDate: values.startDate,
            startTime: values.startTime,
            title: values.title,
          },
          previous: {
            description: task.description,
            dueDate: task.dueDate,
            durationMinutes: task.durationMinutes,
            startDate: task.startDate,
            startTime: task.startTime,
            title: task.title,
          },
        }),
        isRecurring,
        nextRecurrence: values.recurrence,
        nextTagIds: values.tagIds,
        previousRecurrence: resolvedRecurrence,
        previousTagIds: task.tags.map((tag) => tag.id),
      }),
    [isRecurring, resolvedRecurrence, task]
  );

  /** Save through the scope question when the task repeats. */
  const submit = useCallback(
    (values: TaskFormValues) => {
      if (saveBlocked) {
        return;
      }
      const decision = isDeleted ? null : scopeDecisionFor(values);
      if (decision?.action === "prompt") {
        askScope(decision.defaultScope);
        return;
      }

      commitUpdate(values, decision?.scope ?? "this");
    },
    [askScope, commitUpdate, isDeleted, saveBlocked, scopeDecisionFor]
  );

  // Mark done saves unsaved edits with it, so they're never dropped: in one
  // save where it can, through the scope dialog when the task repeats.
  const handleToggleDone = useCallback(() => {
    // As with Save, the browser points at a missing title, or at a link that
    // isn't one yet, which would be lost.
    if (committed.current || !formRef.current?.reportValidity()) {
      return;
    }
    const status = task.status === "done" ? "todo" : "done";
    const values = getValues();
    // Against what's saved now, not when the editor opened: another device
    // can have changed a field that was then set back here.
    const isEdited = keepUnchanged(saved, values) !== saved;
    const decision = isEdited ? scopeDecisionFor(values) : null;
    if (!decision) {
      committed.current = true;
      toggleDone(task);
      newSubtask.add();
      onClose();
      return;
    }
    if (decision.action === "prompt") {
      pendingStatusRef.current = status;
      askScope(decision.defaultScope);
      return;
    }
    commitUpdate(values, decision.scope, { status });
  }, [
    commitUpdate,
    getValues,
    newSubtask,
    onClose,
    saved,
    scopeDecisionFor,
    task,
    toggleDone,
    askScope,
  ]);

  // A tick or a move saves at once on this occurrence, as the row's own
  // checkbox does. Over unsaved notes or items it waits for Save with them.
  const arrangeChecklist = (description: string) => {
    if (!isDeleted && getValues("description") === (task.description ?? "")) {
      updateTask.mutate({ id: task.id, scope: "this", task: { description } });
    }
    setValue("description", description, { shouldDirty: true });
  };

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      formRef.current?.requestSubmit();
    },
    // Not behind a dialog over the editor, where it would re-ask and drop
    // the choice made in it.
    { enabled: open && !isAsking, enableOnFormTags: true },
    [isAsking, open]
  );

  const doneLabel = `Mark ${task.status === "done" ? "not done" : "done"} and close`;

  return (
    <form
      className="space-y-1"
      hidden={hidden}
      onSubmit={handleSubmit(submit)}
      ref={formRef}
    >
      {parent ? (
        <SubtaskParentLink onOpen={onShowTask} parent={parent} />
      ) : null}
      <TaskFields
        canRepeat={!task.parentTaskId && subtasks.length === 0}
        datesError={datesError}
        editForm={form}
        mark={
          <Checkbox
            aria-label={doneLabel}
            checked={task.status === "done"}
            className={MARK}
            disabled={isDeleted || saveBlocked}
            onCheckedChange={handleToggleDone}
            title={doneLabel}
          />
        }
        onArrangeChecklist={arrangeChecklist}
        onMakeSubtask={
          canHaveSubtasks && !isDeleted
            ? (item) => {
                createTask.mutate({
                  id: uuidv7(),
                  parentTaskId: task.id,
                  status: item.done ? "done" : "todo",
                  title: item.text,
                });
                newSubtaskRef.current?.focus();
              }
            : undefined
        }
        onRepeatOpenChange={(isOpen) =>
          setRepeatedBefore(isOpen ? recurrence !== null : null)
        }
        repeatOff={newSubtask.typed.trim() !== ""}
        setField={(name, value) => setValue(name, value, { shouldDirty: true })}
        subtasks={
          canHaveSubtasks ? (
            // With a repeat picked it leaves as the panel closes, and a press
            // in it would lose the focus.
            <div
              className={isDeleted ? "opacity-50" : undefined}
              inert={isDeleted || recurrence !== null}
            >
              <TaskSubtasks
                fieldRef={newSubtaskRef}
                newSubtask={newSubtask}
                onOpen={onShowTask}
                parent={task}
                subtasks={subtasks}
              />
            </div>
          ) : null
        }
        values={form.watch()}
      />

      <EditorActions
        onCancel={onClose}
        saveDisabled={saveBlocked}
        saveLabel={isDeleted ? "Save as new task" : "Save"}
      >
        {isDeleted ? (
          // In the space of the button, so nothing moves under a hand that is
          // typing.
          <p className="text-destructive flex-1 text-xs" role="alert">
            This task no longer exists
          </p>
        ) : (
          <AlertDialog
            onOpenChange={setShowDeleteConfirm}
            open={showDeleteConfirm}
          >
            <AlertDialogTrigger asChild>
              <EditorDeleteButton aria-label="Delete task" />
            </AlertDialogTrigger>
            <TaskDeleteQuestion
              isRecurring={isRecurring}
              // Opened with Backspace, focus goes back to the editor it came
              // from. (Radix would send it to the trash icon, whose tooltip
              // would then take the next Escape.) Opened from the icon, it
              // returns to the icon, as a dialog should.
              onCloseAutoFocus={(e) => {
                if (!deleteFromKeyRef.current) {
                  return;
                }
                e.preventDefault();
                deleteFromKeyRef.current = false;
                editorRef.current?.focus();
              }}
              onDelete={confirmDelete}
              taskId={task.id}
            />
          </AlertDialog>
        )}
      </EditorActions>

      <RecurrenceScopeDialog
        confirmLabel="Apply"
        description={SCOPE_DIALOG_COPY.saveTask.description}
        onConfirm={() => {
          const status = pendingStatusRef.current;
          pendingStatusRef.current = null;
          commitUpdate(getValues(), tagScope, status ? { status } : {});
        }}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            pendingStatusRef.current = null;
          }
          setShowTagScopeDialog(nextOpen);
        }}
        onValueChange={(value) => setTagScope(value as UpdateScope)}
        open={showTagScopeDialog && !isDeleted}
        options={TASK_UPDATE_SCOPE_OPTIONS}
        title={SCOPE_DIALOG_COPY.saveTask.title}
        value={tagScope}
      />
    </form>
  );
}

export function TaskCreateForm({
  createInteropRef,
  hasChangesRef,
  initialValues,
  isAsking = false,
  isClosing = false,
  isOneLine: startsAsOneLine = false,
  submitRef,
  onCancel,
  onCreated,
  onSave,
}: {
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
  hasChangesRef: Ref<() => boolean>;
  initialValues: Partial<TaskFormValues>;
  /** "Discard changes?" is up, over the form. */
  isAsking?: boolean;
  /** Cancelled and sliding out: a late Enter must not create the task. */
  isClosing?: boolean;
  /** At first only the title and its chips, which stay for the next task. */
  isOneLine?: boolean;
  submitRef?: React.Ref<() => boolean>;
  onCancel?: () => void;
  onCreated?: () => void;
  /** Save, where its button is outside the form. */
  onSave?: () => void;
}) {
  const submitted = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { createTask } = useTaskMutations();
  const { tagsQuery } = useTags();
  const [given, setGiven] = useState(() =>
    buildTaskCreateValues(initialValues)
  );
  const [edits, setEdits] = useState<Partial<TaskFormValues>>({});
  const [isOneLine, setIsOneLine] = useState(startsAsOneLine);
  /** The chips taken off: parts of the reading, "day" and tags by ID. */
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const initial = {
    ...given,
    startDate:
      without.has("start") || without.has("day") ? null : given.startDate,
    tagIds: given.tagIds.filter((id) => !without.has(id)),
  };
  const text = (edits.title ?? initial.title).trim();
  const magic = useMagicTask(
    text,
    (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name }))
  );
  const { linkMetaMap, linkQueries } = useTaskLinkMetadata(
    edits.links?.map((link) => link.url) ?? magic.parse.task?.links ?? []
  );

  function resolveDraft(parsed: ParsedTask | null) {
    const read =
      parsed &&
      taskReadingAfterEdits(
        parsed,
        edits,
        // "At 3pm" is on the day the task was added on, not today.
        { ...initial, ...edits }.startDate ?? undefined,
        without
      );
    const values = { ...withReading(initial, read, linkMetaMap), ...edits };
    if (edits.links) {
      values.links = edits.links.map((link) => linkMetaMap[link.url] ?? link);
      const first = values.links[0];
      values.durationMinutes =
        edits.durationMinutes ??
        read?.durationMinutes ??
        (first && getLinkDurationMinutes(first)) ??
        initial.durationMinutes;
    }
    const title = resolvedTitle(values, read) || text;
    return { read, title, values };
  }
  const { read, title, values } = resolveDraft(magic.parse.task);
  const blocked = Boolean(values.recurrence && !values.startDate);
  const canCreate = Boolean(text || values.links.length) && !blocked;

  function focusTitle() {
    formRef.current?.querySelector("textarea")?.focus({ focusVisible: false });
  }

  function submit() {
    // The browser points at a link that isn't one yet, which would be lost.
    if (!(isClosing || formRef.current?.reportValidity())) {
      return false;
    }
    if (isClosing || !canCreate || submitted.current) {
      return canCreate;
    }
    function create(parsed: ParsedTask | null) {
      const final = resolveDraft(parsed);
      createTask.mutate({
        ...final.values,
        description: final.values.description.trim() || null,
        id: uuidv7(),
        title: final.title,
      });
    }
    if (magic.parse.status === "done") {
      create(magic.parse.task);
    } else {
      magic.resolve().then(create);
    }
    if (isOneLine) {
      setEdits({});
      setWithout(new Set());
      focusTitle();
    } else {
      submitted.current = true;
      onCreated?.();
    }
    return true;
  }

  const takeOff = (field: string) => () => {
    // The chip goes, and the focus would go with it.
    focusTitle();
    // The list's own day. One that's typed later still counts.
    const isListDay = field === "start" && !read?.startDate;
    setWithout((current) => new Set(current).add(isListDay ? "day" : field));
  };

  function showAllFields() {
    const sheet = formRef.current?.closest<HTMLElement>("[data-editor]");
    const top = sheet?.getBoundingClientRect().top ?? 0;
    flushSync(() => setIsOneLine(false));
    focusTitle();
    if (sheet && !isStill()) {
      // Slides on up, or the title would be somewhere else at once. Not by
      // `transform`, which slides it out if it's closed meanwhile, and on top
      // of the `translate` that centers it in a window that grew wide.
      const below = top - sheet.getBoundingClientRect().top;
      sheet.animate(
        { translate: [`0 ${below}px`, "0 0"] },
        {
          composite: "add",
          duration: 300,
          easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        }
      );
    }
  }

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      submit();
    },
    { enabled: Boolean(onCreated) && !isAsking, enableOnFormTags: true },
    [submit]
  );
  useImperativeHandle(submitRef, () => submit);
  // Against the props: the Event tab hands its words over as `initial`.
  useImperativeHandle(
    hasChangesRef,
    () => () =>
      // The one line has no field for a link.
      Boolean(formRef.current?.link?.value.trim()) ||
      JSON.stringify({ ...given, ...edits }) !==
        JSON.stringify(buildTaskCreateValues(initialValues))
  );
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields(fields: CalendarCreateSharedFields) {
      setGiven(
        buildTaskCreateValues({
          title: fields.title,
          description: fields.description,
          startDate: fields.startDate
            ? pickerDateToTemporal(fields.startDate)
            : null,
          startTime: fields.startTime
            ? Temporal.PlainTime.from(fields.startTime)
            : null,
          durationMinutes: Math.max(5, Math.round(fields.durationMinutes)),
        })
      );
      setEdits({});
    },
    getSharedFields: () => getSharedFieldsFromTaskValues(values),
  }));

  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        (onSave ?? submit)();
      }}
      ref={formRef}
    >
      <TaskFields
        chips={
          isOneLine ? (
            <>
              <ReadChips
                dueDate={values.dueDate}
                durationMinutes={read?.durationMinutes ?? null}
                links={values.links.map(({ url }) => url)}
                onRemove={takeOff}
                recurrence={values.recurrence}
                startDate={values.startDate}
                startTime={values.startTime}
                tagIds={values.tagIds}
              />
              {values.description && (
                <PreviewBadge onRemove={takeOff("note")}>
                  <AlignLeft className="size-3.5" />
                  <span className="max-w-40 truncate">
                    {values.description}
                  </span>
                </PreviewBadge>
              )}
            </>
          ) : null
        }
        loadingLinks={linkQueries.some((query) => query.isPending)}
        savedTitle={
          magic.parse.status === "reading" &&
          magic.parse.task?.spans.every((span) => span.label === "T")
            ? text
            : title
        }
        setField={(name, value) => {
          setEdits((current) => ({ ...current, [name]: value }));
          if (isOneLine && name === "title" && text && !value) {
            // Emptied for another task, to read anew.
            setWithout(new Set());
          }
        }}
        values={values}
      />
      {isOneLine && (
        // On a phone's side, where a keyboard leaves little, beside the chips.
        // biome-ignore lint/a11y/noStaticElementInteractions: a second tap on Add, disabled by the first, lands here and must leave the cursor in the title
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above
        <div
          className="phone-sideways:-mt-12 phone-sideways:ml-auto phone-sideways:w-fit flex justify-between *:text-sm"
          onMouseDown={(e) => e.preventDefault()}
        >
          <Button onClick={showAllFields} variant="ghost">
            <SlidersHorizontal />
            Details
          </Button>
          <Button disabled={!canCreate} type="submit">
            Add
          </Button>
        </div>
      )}
      {onCancel && !isOneLine && (
        <EditorActions
          onCancel={onCancel}
          saveDisabled={!canCreate}
          saveLabel="Add"
        />
      )}
      {/* Without a button of its own, a form ignores Enter. */}
      {!onCancel && <input disabled={!canCreate} hidden type="submit" />}
    </form>
  );
}

/** Under a new task's title, as on the phone. */
function titleNote(typed: string, saved: string): string | null {
  if (!(typed || saved)) {
    return `Try “${TASK_TITLE_EXAMPLE}”`;
  }
  // A capital letter alone isn't worth a line.
  return saved.toLowerCase() === typed.toLowerCase()
    ? null
    : `Saves as ${saved}`;
}

function TaskFields({
  canRepeat = true,
  chips,
  datesError,
  mark,
  onArrangeChecklist,
  onMakeSubtask,
  onRepeatOpenChange,
  repeatOff,
  values,
  setField,
  savedTitle,
  loadingLinks,
  editForm,
  subtasks,
}: {
  /** False for a subtask or a task with subtasks: neither may repeat. */
  canRepeat?: boolean;
  /** What the title was read as, in place of all other fields. */
  chips?: ReactNode;
  /** Why the dates can't be saved, under them. */
  datesError?: string | null;
  /** What ticks it, beside its title. */
  mark?: ReactNode;
  values: TaskFormValues;
  setField: <K extends keyof TaskFormValues>(
    name: K,
    value: FieldPathValue<TaskFormValues, K>
  ) => void;
  onArrangeChecklist?: (description: string) => void;
  /** Make a subtask titled as a checklist item, which leaves the notes. */
  onMakeSubtask?: (item: ChecklistItem) => void;
  onRepeatOpenChange?: (isOpen: boolean) => void;
  /**
   * While a first subtask is typed. Repeat leaves once that's made: any sooner,
   * and the line would move under the typing.
   */
  repeatOff?: boolean;
  savedTitle?: string;
  loadingLinks?: boolean;
  editForm?: UseFormReturn<TaskFormValues>;
  /** The task's subtasks, under its checklist. */
  subtasks?: ReactNode;
}) {
  const { parseLink } = useTaskMutations();
  const today = useAtomValue(todayPlainDateAtom);
  const [startIsRepeats, setStartIsRepeats] = useState(false);
  const setDescription = (next: string) => setField("description", next);
  const { notes } = readChecklist(values.description);
  const {
    description,
    startDate,
    startTime,
    dueDate,
    durationMinutes,
    links,
    recurrence,
  } = values;
  const titleRow = (
    <EditorRow icon={mark ?? <CircleDashed />}>
      <TitleField
        note={
          savedTitle === undefined
            ? undefined
            : titleNote(values.title.trim(), savedTitle)
        }
        onValueChange={(title) => setField("title", title)}
        placeholder="Task title"
        // A new task can take its title from its link.
        required={savedTitle === undefined || links.length === 0}
        value={values.title}
      />
    </EditorRow>
  );
  if (chips) {
    return (
      <>
        {titleRow}
        <EditorRow icon={null}>
          {/* One line whatever is read, so that nothing moves as you type. */}
          <div className="phone-sideways:mr-36 phone:mask-r-from-[calc(100%-1rem)] -mr-4 flex min-h-11 [scrollbar-width:none] items-center gap-1.5 overflow-x-auto pr-4 pl-1.5 *:shrink-0">
            {chips}
          </div>
        </EditorRow>
      </>
    );
  }
  return (
    <>
      {titleRow}
      <EditorRow icon={<Clock />}>
        <div className="flex flex-wrap">
          <DatePicker
            label="Start date"
            onClear={() => {
              setField("startDate", null);
              setField("startTime", null);
            }}
            onPick={(start) => {
              setField("startDate", start);
              setStartIsRepeats(false);
              if (
                recurrence?.until &&
                Temporal.PlainDate.compare(
                  start,
                  Temporal.PlainDate.from(recurrence.until)
                ) > 0
              ) {
                setField("recurrence", {
                  ...recurrence,
                  until: start.toString(),
                });
              }
            }}
            value={startDate}
          />
          <TimePicker
            label="Time"
            onChange={(time) =>
              setField("startTime", time ? Temporal.PlainTime.from(time) : null)
            }
            value={startTime?.toString({ smallestUnit: "minute" }) ?? ""}
          />
          <DurationPicker
            onChange={(minutes) => setField("durationMinutes", minutes)}
            value={durationMinutes}
          />
        </div>
      </EditorRow>
      <EditorRow icon={<CalendarCheck />}>
        <DatePicker
          before="Due "
          from={startDate}
          label="Due date"
          onClear={() => setField("dueDate", null)}
          onPick={(due) => setField("dueDate", due)}
          value={dueDate}
        />
      </EditorRow>
      {canRepeat ? (
        <div className={repeatOff ? "opacity-50" : undefined} inert={repeatOff}>
          <EditorRow icon={<Repeat />}>
            <RecurrenceEditor
              onChange={(value) => {
                setField("recurrence", value);
                // A repeat needs a day to count from; "Never" takes it back.
                if (value && !startDate) {
                  setField("startDate", today);
                  setStartIsRepeats(true);
                } else if (!value && startIsRepeats) {
                  setField("startDate", null);
                  setStartIsRepeats(false);
                }
              }}
              onOpenChange={onRepeatOpenChange}
              start={startDate ?? today}
              value={recurrence}
            />
          </EditorRow>
        </div>
      ) : null}
      {recurrence && !startDate ? (
        <p className="text-destructive pl-7.5 text-xs">
          Pick a start date to repeat this task.
        </p>
      ) : null}
      {datesError ? (
        <p className="text-destructive pl-7.5 text-xs" role="alert">
          {datesError}
        </p>
      ) : null}
      <TaskChecklist
        description={description}
        onArrange={onArrangeChecklist ?? setDescription}
        onChange={setDescription}
        onMakeSubtask={onMakeSubtask}
      />
      {subtasks}
      <EditorRow icon={<Tag />}>
        <TagPicker
          onChange={(ids) => setField("tagIds", ids)}
          value={values.tagIds}
        />
      </EditorRow>
      <LinkListEditor
        isParsing={loadingLinks ?? parseLink.isPending}
        links={links}
        onAddLink={(url) => {
          // Insert an unknown placeholder immediately so the link
          // is persisted even if the user saves before parse completes.
          const placeholder: LinkMeta = {
            fetchedAt: new Date().toISOString(),
            provider: "unknown",
            url,
          };
          const isFirstLink = links.length === 0;
          setField("links", dedupeLinks([...links, placeholder]));

          if (!editForm) {
            return;
          }
          // mutate()'s onSuccess fires only for the latest call, so a second link
          // would leave the first a placeholder. A failed parse keeps it too.
          parseLink
            .mutateAsync(url)
            .then((meta) => {
              const { getValues, setValue } = editForm;
              const latest = getValues("links") ?? [];
              setValue(
                "links",
                dedupeLinks(latest.map((l) => (l.url === url ? meta : l))),
                { shouldDirty: true }
              );

              if (isFirstLink) {
                if (meta.title && !getValues("title")?.trim()) {
                  setValue("title", meta.title, { shouldDirty: true });
                }
                const duration = getLinkDurationMinutes(meta);
                if (duration !== null) {
                  setValue("durationMinutes", duration, { shouldDirty: true });
                }
              }
            })
            .catch(() => undefined);
        }}
        onRemoveLink={(index) =>
          setField(
            "links",
            links.filter((_, i) => i !== index)
          )
        }
      />
      <EditorRow icon={<AlignLeft />}>
        <textarea
          aria-label="Notes"
          className={FIELD}
          onChange={(e) =>
            setDescription(withNotes(description, e.target.value))
          }
          placeholder="Add notes"
          rows={rowsOf(notes, 42)}
          value={notes}
        />
      </EditorRow>
    </>
  );
}

function LinkMetaPreview({
  meta,
  onRemove,
}: {
  meta: LinkMeta;
  onRemove?: () => void;
}) {
  const label = getProviderLabel(meta.provider);
  const durationMinutes = getLinkDurationMinutes(meta);
  const wordCount = getLinkWordCount(meta);
  const title = meta.title ?? "Untitled";

  return (
    <div className="group hover:bg-muted flex items-center gap-2 rounded-md px-1.5 py-1">
      {meta.thumbnailUrl && (
        <Image
          alt=""
          className="h-8 w-12 shrink-0 rounded object-cover"
          height={32}
          src={meta.thumbnailUrl}
          unoptimized
          width={48}
        />
      )}
      <button
        className="focus-visible:ring-ring/50 min-w-0 flex-1 cursor-pointer rounded-sm text-left outline-none focus-visible:ring-2"
        onClick={() => window.open(meta.url, "_blank", "noopener,noreferrer")}
        type="button"
      >
        <p className="phone:text-base truncate text-sm">{title}</p>
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          <span>{label}</span>
          {durationMinutes !== null && <span>{durationMinutes}m</span>}
          {wordCount !== null && (
            <span>{wordCount.toLocaleString()} words</span>
          )}
        </div>
      </button>
      {onRemove && (
        <button
          aria-label={`Remove ${title}`}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 rounded p-0.5 opacity-0 transition-opacity outline-none group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 pointer-coarse:opacity-100"
          onClick={onRemove}
          type="button"
        >
          <XCircle className="size-4" />
        </button>
      )}
    </div>
  );
}

function LinkListEditor({
  links,
  isParsing,
  onAddLink,
  onRemoveLink,
}: {
  isParsing: boolean;
  links: LinkMeta[];
  onAddLink: (url: string) => void;
  onRemoveLink: (index: number) => void;
}) {
  const [linkInput, setLinkInput] = useState("");
  const fieldRef = useRef<HTMLInputElement>(null);

  const submitUrl = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }
    if (!URL_REGEX.test(trimmed)) {
      return;
    }
    if (links.some((l) => l.url === trimmed)) {
      setLinkInput("");
      return;
    }
    onAddLink(trimmed);
    setLinkInput("");
  };

  // Once the press that left the field is over, just before its click: a new
  // row would move Save, or the title's checkbox, from under the press.
  const addLeft = useEffectEvent(() => {
    if (document.activeElement !== fieldRef.current) {
      submitUrl(linkInput);
    }
  });
  useMountEffect(() => {
    window.addEventListener("mouseup", addLeft, true);
    return () => window.removeEventListener("mouseup", addLeft, true);
  });

  return (
    <EditorRow icon={<Link2 />}>
      {links.map((meta, index) => (
        <LinkMetaPreview
          key={meta.url}
          meta={meta}
          onRemove={() => onRemoveLink(index)}
        />
      ))}
      <div className="relative">
        <input
          aria-label="Add a link"
          className={FIELD}
          // The forms ask for it by name before they close.
          name="link"
          onChange={(e) => setLinkInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
            }
            if (e.key === "Enter" || e.key === "Tab") {
              submitUrl(linkInput);
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text/plain").trim();
            if (pasted && URL_REGEX.test(pasted)) {
              e.preventDefault();
              submitUrl(pasted);
            }
          }}
          // The browser alone takes "example.com:8080" for a whole address.
          pattern="https?://\S+"
          placeholder="Add a link"
          ref={fieldRef}
          title="A link that starts with https://"
          type="url"
          value={linkInput}
        />
        {isParsing && (
          <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />
        )}
      </div>
    </EditorRow>
  );
}
