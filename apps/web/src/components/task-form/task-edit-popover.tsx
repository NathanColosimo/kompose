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
import type { ChecklistItem } from "@kompose/state/checklist";
import { readChecklist, withNotes } from "@kompose/state/checklist";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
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
import { outsideParent, subtasksOf } from "@kompose/state/subtasks";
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
import { useAtom, useAtomValue } from "jotai";
import {
  CalendarCheck,
  CalendarClock,
  Check,
  Link2,
  Loader2,
  Trash2,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import type { ReactElement, ReactNode, Ref, RefObject } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  FieldPathValue,
  UseFormReturn,
  UseFormSetValue,
} from "react-hook-form";
import { useForm, useWatch } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { TagPicker } from "@/components/tags/tag-picker";
import { TitleField } from "@/components/title-field";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { DurationPicker } from "@/components/ui/duration-picker";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverActions,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import { useEditorPlace } from "@/hooks/use-editor-place";
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import { cn } from "@/lib/utils";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../calendar/event-creation/create-form-shared";
import { Label } from "../ui/label";
import { RecurrenceEditor } from "./recurrence-editor";
import { TaskChecklist } from "./task-checklist";
import { TaskDeleteQuestion } from "./task-delete-question";
import { taskReadingAfterEdits } from "./task-reading";
import { SubtaskParentLink, TaskSubtasks } from "./task-subtasks";

interface TaskEditPopoverProps {
  children: ReactElement;
  surface: "calendar" | "sidebar";
  task: Task;
}

const EMPTY_TASK_FORM_VALUES: TaskFormValues = {
  description: "",
  dueDate: null,
  durationMinutes: 30,
  links: [],
  recurrence: null,
  startDate: null,
  startTime: null,
  tagIds: [],
  title: "",
};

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
  const [isAddingSubtask, setIsAddingSubtask] = useState(false);
  // Every row and block has an editor, so a closed one reads no more of the
  // list than this: it would be drawn again whenever any task changed.
  const { data: over } = useTasksQuery({
    select: (tasks) => tasks.find((other) => other.id === overId),
  });
  const today = useAtomValue(todayPlainDateAtom);
  const shown = over ?? task;
  const showTask = (id: string) => setOverId(id === task.id ? null : id);

  const handleCancel = useCallback(() => {
    setOpen(false);
    setOverId(null);
    setIsAddingSubtask(false);
  }, []);
  // Each form on show or underneath says whether it has unsaved changes.
  const taskChangedRef = useRef<(() => boolean) | null>(null);
  const overChangedRef = useRef<(() => boolean) | null>(null);
  const subtaskChangedRef = useRef<(() => boolean) | null>(null);
  const { isAsking, leave, onLeave, question } = useDiscardQuestion({
    discard: handleCancel,
    hasChanges: () =>
      [taskChangedRef, overChangedRef, subtaskChangedRef].some((ref) =>
        ref.current?.()
      ),
  });
  const leaveSubtask = () =>
    leave({
      discard: () => setIsAddingSubtask(false),
      hasChanges: () => subtaskChangedRef.current?.(),
    });
  const leaveOver = (id: string) =>
    leave({
      discard: () => showTask(id),
      hasChanges: () => overChangedRef.current?.(),
    });
  const contentRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const { content } = useEditorPlace(open, () => triggerRef.current);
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
      if (!(matchesOpenRequest && openRequest)) {
        return;
      }
      // Opened from search, the task can be scrolled out of its list or
      // the calendar's hours; the editor follows it, so bring it into view.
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
      <PopoverContent
        {...content}
        className="max-h-(--radix-popover-content-available-height) w-90 max-w-(--radix-popover-content-available-width) scroll-pb-16 space-y-3 overflow-y-auto p-4"
        data-editor=""
        // React would bubble it to the task's own menu (`TaskActionMenu`),
        // the editor's parent in React's tree; the browser's menu stays.
        onContextMenu={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          // Back to the form underneath, if any.
          if (isAddingSubtask) {
            leaveSubtask();
          } else if (over) {
            leaveOver(task.id);
          } else {
            leave();
          }
        }}
        onInteractOutside={onLeave}
        onOpenAutoFocus={handleOpenAutoFocus}
        ref={contentRef}
      >
        <TaskEditForm
          editorRef={contentRef}
          hasChangesRef={taskChangedRef}
          hidden={over !== undefined || isAddingSubtask}
          key={task.id}
          onAddSubtask={() => setIsAddingSubtask(true)}
          onClose={handleCancel}
          onShowTask={showTask}
          open={open && !over && !isAddingSubtask && !isAsking}
          task={task}
        />
        {over ? (
          <TaskEditForm
            editorRef={contentRef}
            hasChangesRef={overChangedRef}
            hidden={isAddingSubtask}
            key={over.id}
            onAddSubtask={() => setIsAddingSubtask(true)}
            onClose={() => setOverId(null)}
            onShowTask={leaveOver}
            open={open && !isAddingSubtask && !isAsking}
            task={over}
          />
        ) : null}
        {isAddingSubtask ? (
          <>
            <SubtaskParentLink onOpen={leaveSubtask} parent={shown} />
            <TaskCreateForm
              hasChangesRef={subtaskChangedRef}
              // Starts today, or on the nearest day inside the parent's dates.
              initialValues={moveSubtaskInsideParent(
                { dueDate: null, startDate: today },
                shown
              )}
              isAsking={isAsking}
              onCreated={() => setIsAddingSubtask(false)}
              parent={shown}
            />
          </>
        ) : null}
        {question}
      </PopoverContent>
    </Popover>
  );
}

/**
 * A move or resize while the editor is open updates its times, keeping any
 * other unsaved edits, so Save can't write the old times back.
 */
function useSyncedSchedule(
  task: Task,
  setValue: UseFormSetValue<TaskFormValues>
) {
  const scheduleKey = `${task.startDate}|${task.startTime}|${task.durationMinutes}`;
  const lastScheduleKeyRef = useRef(scheduleKey);
  useEffect(() => {
    if (scheduleKey === lastScheduleKeyRef.current) {
      return;
    }
    lastScheduleKeyRef.current = scheduleKey;
    setValue("startDate", task.startDate ?? null);
    setValue("startTime", task.startTime ?? null);
    setValue("durationMinutes", task.durationMinutes);
  }, [scheduleKey, setValue, task]);
}

/** Cancel and Save. */
function TaskEditorCloseActions({
  onCancel,
  saveBlocked,
}: {
  onCancel: () => void;
  /** The form can't be saved as is; the form says why. */
  saveBlocked: boolean;
}) {
  return (
    <div className="ml-auto flex gap-2">
      <Button onClick={onCancel} size="sm" type="button" variant="ghost">
        Cancel
      </Button>
      <Button disabled={saveBlocked} size="sm" type="submit">
        Save
      </Button>
    </div>
  );
}

/** Done / Not done; narrow calendar blocks hide their checkbox, so it's here too. */
function TaskDoneButton({
  disabled,
  isDone,
  onClick,
}: {
  /** The repeat can't save. */
  disabled: boolean;
  isDone: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      disabled={disabled}
      onClick={onClick}
      size="sm"
      type="button"
      variant="outline"
    >
      {isDone ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />}
      {isDone ? "Mark not done" : "Mark done"}
    </Button>
  );
}

/** Edits a task: Save, Mark done and Delete, with the scope question for a series. */
function TaskEditForm({
  editorRef,
  hasChangesRef,
  hidden,
  task: initialTask,
  onAddSubtask,
  onClose,
  onShowTask,
  open,
}: {
  task: Task;
  hasChangesRef: Ref<() => boolean>;
  /** Another form is shown over it. */
  hidden: boolean;
  /** Show the form for a new subtask of this task. */
  onAddSubtask: () => void;
  onClose: () => void;
  /** Show a subtask, or the parent, in the editor. */
  onShowTask: (taskId: string) => void;
  editorRef: RefObject<HTMLDivElement | null>;
  /** Open and shown, so its keys work. */
  open: boolean;
}) {
  useKeepGridLayout();
  const committed = useRef(false);
  const tasksQuery = useTasksQuery();
  const { createTask, deleteTask, updateTask, updateTaskOrAsk } =
    useTaskMutations();
  // The grid pins the trigger's layout while editing. Checklist saves and
  // schedule changes still need the latest task.
  const task = useMemo(
    () =>
      tasksQuery.data?.find((item) => item.id === initialTask.id) ??
      initialTask,
    [initialTask, tasksQuery.data]
  );
  const parent = tasksQuery.data?.find(
    (other) => other.id === task.parentTaskId
  );
  const subtasks = subtasksOf(tasksQuery.data ?? [], task.id);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagScopeDialog, setShowTagScopeDialog] = useState(false);
  const [tagScope, setTagScope] = useState<UpdateScope>("this");
  const pendingUpdateRef = useRef<TaskFormValues | null>(null);
  /** Mark done waiting on the scope dialog for the edits saved with it. */
  const pendingStatusRef = useRef<"done" | "todo" | null>(null);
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
      onClose();
      deleteTask.mutate({ id: task.id, scope });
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
    {
      enabled: open && !showTagScopeDialog && !showDeleteConfirm,
    },
    [open, showDeleteConfirm, showTagScopeDialog]
  );

  const form = useForm<TaskFormValues>({
    defaultValues: buildTaskEditValues(task, resolvedRecurrence),
  });
  const formRef = useRef<HTMLFormElement>(null);
  const {
    control,
    setValue,
    handleSubmit,
    getValues,
    formState: { isDirty },
  } = form;

  useSyncedSchedule(task, setValue);

  // Against the task as it is now, not as it opened: a move or a tick made
  // here is already saved, and an edit put back is no change.
  useImperativeHandle(hasChangesRef, () => () => {
    const values = getValues();
    return (
      isDirty &&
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
      const normalizedDuration =
        Number.isFinite(values.durationMinutes) && values.durationMinutes > 0
          ? Math.round(values.durationMinutes)
          : (task.durationMinutes ?? 30);

      updateTaskOrAsk({
        id: task.id,
        scope,
        task: {
          // Trimmed as on the phone: notes typed like a checklist item lose
          // the blank line that kept them notes, and become checklist items.
          description: values.description.trim() || null,
          dueDate: values.dueDate,
          durationMinutes: normalizedDuration,
          links: values.links,
          recurrence: values.recurrence,
          startDate: values.startDate,
          startTime: values.startTime,
          tagIds: values.tagIds,
          title: values.title.trim(),
          ...extra,
        },
      });
      onClose();
    },
    [onClose, task, updateTaskOrAsk]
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
      const decision = scopeDecisionFor(values);
      if (decision.action === "prompt") {
        pendingUpdateRef.current = values;
        askScope(decision.defaultScope);
        return;
      }

      commitUpdate(values, decision.scope);
    },
    [askScope, commitUpdate, saveBlocked, scopeDecisionFor]
  );

  // Mark done saves unsaved edits with it, so they're never dropped: in one
  // save where it can, through the scope dialog when the task repeats.
  const handleToggleDone = useCallback(() => {
    if (committed.current) {
      return;
    }
    const status = task.status === "done" ? "todo" : "done";
    const values = getValues();
    const decision = isDirty ? scopeDecisionFor(values) : null;
    if (!decision) {
      committed.current = true;
      updateTaskOrAsk({ id: task.id, scope: "this", task: { status } });
      onClose();
      return;
    }
    if (decision.action === "prompt") {
      pendingUpdateRef.current = values;
      pendingStatusRef.current = status;
      askScope(decision.defaultScope);
      return;
    }
    commitUpdate(values, decision.scope, { status });
  }, [
    commitUpdate,
    getValues,
    isDirty,
    onClose,
    scopeDecisionFor,
    task,
    updateTaskOrAsk,
    askScope,
  ]);

  // A tick or a move saves at once on this occurrence, as the row's own
  // checkbox does. Over unsaved notes or items it waits for Save with them.
  const arrangeChecklist = (description: string) => {
    if (getValues("description") === (task.description ?? "")) {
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
    {
      enabled: open && !showTagScopeDialog && !showDeleteConfirm,
      enableOnFormTags: true,
    },
    [open, showDeleteConfirm, showTagScopeDialog]
  );

  return (
    <form
      className="space-y-3"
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
        onArrangeChecklist={arrangeChecklist}
        onMakeSubtask={
          canHaveSubtasks
            ? (item) =>
                createTask.mutate({
                  parentTaskId: task.id,
                  status: item.done ? "done" : "todo",
                  title: item.text,
                })
            : undefined
        }
        onRepeatOpenChange={(isOpen) =>
          setRepeatedBefore(isOpen ? recurrence !== null : null)
        }
        setField={(name, value) => setValue(name, value, { shouldDirty: true })}
        subtasks={
          canHaveSubtasks ? (
            // With a repeat picked it leaves as the panel closes, and a press
            // in it would lose the focus.
            <div inert={recurrence !== null}>
              <TaskSubtasks
                onAdd={onAddSubtask}
                onOpen={onShowTask}
                parent={task}
                subtasks={subtasks}
              />
            </div>
          ) : null
        }
        values={form.watch()}
      />

      <PopoverActions className="phone:contents space-y-3">
        <Separator className="phone:hidden" />
        {/* Wraps rather than clipping Save if the labels grow (larger text). */}
        <div className="phone-sheet-actions flex flex-wrap items-center gap-2">
          <AlertDialog
            onOpenChange={setShowDeleteConfirm}
            open={showDeleteConfirm}
          >
            {/* An icon, so Delete, Mark done, Cancel and Save fit one row
                in the 360px editor. */}
            <Tooltip>
              <TooltipTrigger asChild>
                <AlertDialogTrigger asChild>
                  <Button
                    aria-label="Delete task"
                    className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    size="icon-sm"
                    type="button"
                    variant="outline"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </AlertDialogTrigger>
              </TooltipTrigger>
              <TooltipContent>Delete</TooltipContent>
            </Tooltip>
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
          <TaskDoneButton
            disabled={saveBlocked}
            isDone={task.status === "done"}
            onClick={handleToggleDone}
          />
          <TaskEditorCloseActions onCancel={onClose} saveBlocked={saveBlocked} />
        </div>
      </PopoverActions>

      <RecurrenceScopeDialog
        confirmLabel="Apply"
        description={SCOPE_DIALOG_COPY.saveTask.description}
        onConfirm={() => {
          const pendingUpdate = pendingUpdateRef.current;
          if (!pendingUpdate) {
            return;
          }
          const status = pendingStatusRef.current;
          pendingUpdateRef.current = null;
          pendingStatusRef.current = null;
          commitUpdate(pendingUpdate, tagScope, status ? { status } : {});
        }}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            pendingUpdateRef.current = null;
            pendingStatusRef.current = null;
          }
          setShowTagScopeDialog(nextOpen);
        }}
        onValueChange={(value) => setTagScope(value as UpdateScope)}
        open={showTagScopeDialog}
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
  submitRef,
  onCreated,
  onSave,
  parent,
}: {
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
  hasChangesRef: Ref<() => boolean>;
  initialValues: Partial<TaskFormValues>;
  /** "Discard changes?" is up, over the form. */
  isAsking?: boolean;
  /** Cancelled and sliding out: a late Enter must not create the task. */
  isClosing?: boolean;
  submitRef?: React.Ref<() => boolean>;
  onCreated?: () => void;
  /** Save, where its button is outside the form. */
  onSave?: () => void;
  /** Makes the task a subtask of this one, inside its dates. */
  parent?: Task;
}) {
  const submitted = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { createTask } = useTaskMutations();
  const { tagsQuery } = useTags();
  const [initial, setInitial] = useState(() =>
    buildTaskCreateValues(initialValues)
  );
  const [edits, setEdits] = useState<Partial<TaskFormValues>>({});
  const text = (edits.title ?? initial.title).trim();
  const magic = useMagicTask(
    text,
    (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name }))
  );
  const { linkMetaMap, linkQueries } = useTaskLinkMetadata(
    edits.links?.map((link) => link.url) ?? magic.parse.task?.links ?? []
  );

  function resolveDraft(parsed: ParsedTask | null) {
    // A subtask can't repeat, so "daily" stays in its title, and "at 3pm"
    // is on its start day inside the parent's dates, not today.
    const read =
      parsed &&
      (parent
        ? taskReadingAfterEdits(
            parsed,
            { ...edits, recurrence: null },
            edits.startDate ?? initial.startDate ?? undefined
          )
        : taskReadingAfterEdits(parsed, edits));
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
    return { values, title };
  }
  const { values, title } = resolveDraft(magic.parse.task);
  const datesError = parent ? outsideParent(values, parent) : null;
  const blocked =
    Boolean(values.recurrence && !values.startDate) || datesError !== null;
  const canCreate = Boolean(text || values.links.length) && !blocked;

  function submit() {
    // The browser points at a link that isn't one yet, which would be lost.
    if (!(isClosing || formRef.current?.reportValidity())) {
      return false;
    }
    if (isClosing || !canCreate || submitted.current) {
      return !blocked;
    }
    submitted.current = true;
    function create(parsed: ParsedTask | null) {
      const final = resolveDraft(parsed);
      createTask.mutate({
        ...final.values,
        description: final.values.description.trim() || null,
        parentTaskId: parent?.id,
        title: final.title,
      });
    }
    if (magic.parse.status === "done") {
      create(magic.parse.task);
    } else {
      magic.resolve().then(create);
    }
    onCreated?.();
    return true;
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
      JSON.stringify({ ...initial, ...edits }) !==
      JSON.stringify(buildTaskCreateValues(initialValues))
  );
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields(fields: CalendarCreateSharedFields) {
      setInitial(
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
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        (onSave ?? submit)();
      }}
      ref={formRef}
    >
      <TaskFields
        // The form is shown in an open editor, where nothing else focuses it.
        autoFocus={Boolean(parent)}
        canRepeat={!parent}
        datesError={datesError}
        loadingLinks={linkQueries.some((query) => query.isPending)}
        savedTitle={
          magic.parse.status === "reading" &&
          magic.parse.task?.spans.every((span) => span.label === "T")
            ? text
            : title
        }
        setField={(name, value) =>
          setEdits((current) => ({ ...current, [name]: value }))
        }
        values={values}
      />
      {onCreated ? (
        <div className="phone-sheet-actions flex justify-end">
          <Button disabled={!canCreate} type="submit">
            Create
          </Button>
        </div>
      ) : (
        // Without a button of its own, a form ignores Enter.
        <input disabled={!canCreate} hidden type="submit" />
      )}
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
  autoFocus = false,
  canRepeat = true,
  datesError,
  onArrangeChecklist,
  onMakeSubtask,
  onRepeatOpenChange,
  values,
  setField,
  savedTitle,
  loadingLinks,
  editForm,
  subtasks,
}: {
  autoFocus?: boolean;
  /** False for a subtask or a task with subtasks: neither may repeat. */
  canRepeat?: boolean;
  /** Why the dates can't be saved, under them. */
  datesError?: string | null;
  values: TaskFormValues;
  setField: <K extends keyof TaskFormValues>(
    name: K,
    value: FieldPathValue<TaskFormValues, K>
  ) => void;
  onArrangeChecklist?: (description: string) => void;
  /** Make a subtask titled as a checklist item, which leaves the notes. */
  onMakeSubtask?: (item: ChecklistItem) => void;
  onRepeatOpenChange?: (isOpen: boolean) => void;
  savedTitle?: string;
  loadingLinks?: boolean;
  editForm?: UseFormReturn<TaskFormValues>;
  /** The task's subtasks, under its notes. */
  subtasks?: ReactNode;
}) {
  const { parseLink } = useTaskMutations();
  const titleNoteId = useId();
  const today = useAtomValue(todayPlainDateAtom);
  const [startIsRepeats, setStartIsRepeats] = useState(false);
  const setDescription = (next: string) => setField("description", next);
  const {
    description,
    startDate,
    startTime,
    dueDate,
    durationMinutes,
    links,
    recurrence,
  } = values;
  return (
    <>
      <div>
        <TitleField
          aria-describedby={savedTitle === undefined ? undefined : titleNoteId}
          autoFocus={autoFocus}
          onValueChange={(title) => setField("title", title)}
          placeholder="Task title"
          value={values.title}
        />
        {savedTitle !== undefined && (
          <p
            className="text-muted-foreground h-5 truncate pt-1 text-xs"
            id={titleNoteId}
            title={savedTitle}
          >
            {titleNote(values.title.trim(), savedTitle)}
          </p>
        )}
      </div>
      <TaskChecklist
        description={description}
        onArrange={onArrangeChecklist ?? setDescription}
        onChange={setDescription}
        onMakeSubtask={onMakeSubtask}
      />

      <Textarea
        aria-label="Notes"
        onChange={(e) => setDescription(withNotes(description, e.target.value))}
        placeholder="Add details..."
        value={readChecklist(description).notes}
      />
      {subtasks}

      <Separator />

      {/* Row 1: Start date, time, duration (calendar scheduling), on two
          lines where large text leaves too little room for one */}
      <div className="@container">
        <div className="phone:flex phone:flex-wrap phone:*:flex-auto grid grid-cols-[2fr_1fr_1fr] gap-2 @max-[18rem]:grid-cols-2 @max-[18rem]:*:first:col-span-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                className={cn(
                  "justify-start gap-2 text-left text-xs font-medium",
                  !startDate && "text-muted-foreground"
                )}
                variant="outline"
              >
                <CalendarClock className="size-4 shrink-0" />
                <span className="truncate">
                  {startDate
                    ? `Start: ${formatPlainDate(startDate, {
                        day: "numeric",
                        month: "short",
                      })}`
                    : "Schedule"}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
              <Calendar
                mode="single"
                onSelect={(date) => {
                  const start = date ? pickerDateToTemporal(date) : null;
                  setField("startDate", start);
                  setStartIsRepeats(false);
                  if (!start) {
                    setField("startTime", null);
                  }
                  if (
                    start &&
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
                selected={
                  startDate ? temporalToPickerDate(startDate) : undefined
                }
              />
              {startDate && (
                <div className="border-t p-2">
                  <Button
                    className="hover:bg-accent hover:text-accent-foreground w-full gap-2"
                    onClick={() => {
                      setField("startDate", null);
                      setField("startTime", null);
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <X className="size-4" />
                    Clear date
                  </Button>
                </div>
              )}
            </PopoverContent>
          </Popover>

          <TimePicker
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
      </div>

      {/* Row 2: Due date and Recurrence */}
      <div className="phone:flex phone:flex-wrap phone:*:flex-[1_1_8rem] grid grid-cols-2 gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              className={cn(
                "justify-start gap-2 text-left text-xs font-medium",
                !dueDate && "text-muted-foreground"
              )}
              variant="outline"
            >
              <CalendarCheck className="size-4 shrink-0" />
              {dueDate
                ? `Due: ${formatPlainDate(dueDate, {
                    day: "numeric",
                    month: "short",
                  })}`
                : "Due date"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              onSelect={(date) =>
                setField("dueDate", date ? pickerDateToTemporal(date) : null)
              }
              selected={dueDate ? temporalToPickerDate(dueDate) : undefined}
            />
            {dueDate && (
              <div className="border-t p-2">
                <Button
                  className="hover:bg-accent hover:text-accent-foreground w-full gap-2"
                  onClick={() => setField("dueDate", null)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <X className="size-4" />
                  Clear date
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        {canRepeat ? (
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
        ) : null}
      </div>
      {recurrence && !startDate ? (
        <p className="text-destructive text-xs">
          Pick a start date to repeat this task.
        </p>
      ) : null}
      {datesError ? (
        <p className="text-destructive text-xs" role="alert">
          {datesError}
        </p>
      ) : null}

      <Separator />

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
      <TagPicker
        onChange={(ids) => setField("tagIds", ids)}
        value={values.tagIds}
      />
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

  return (
    <div className="group bg-muted/50 flex items-start gap-2 rounded-md border p-2">
      {meta.thumbnailUrl && (
        <Image
          alt={meta.title ?? "Link thumbnail"}
          className="size-10 shrink-0 rounded object-cover"
          height={40}
          src={meta.thumbnailUrl}
          unoptimized
          width={40}
        />
      )}
      <button
        className="min-w-0 flex-1 cursor-pointer space-y-0.5 text-left"
        onClick={() => window.open(meta.url, "_blank", "noopener,noreferrer")}
        type="button"
      >
        <p className="truncate text-xs font-medium">
          {meta.title ?? "Untitled"}
        </p>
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
          aria-label={`Remove ${meta.title ?? "link"}`}
          className="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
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
  const linkInputId = useId();
  const [linkInput, setLinkInput] = useState("");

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

  return (
    <div className="space-y-2">
      <Label
        className="text-muted-foreground text-xs font-medium"
        htmlFor={linkInputId}
      >
        Links
      </Label>

      {links.map((meta, index) => (
        <LinkMetaPreview
          key={meta.url}
          meta={meta}
          onRemove={() => onRemoveLink(index)}
        />
      ))}

      <div className="relative">
        <span
          aria-hidden
          className="text-muted-foreground absolute top-1/2 left-2 -translate-y-1/2 rounded p-0.5"
        >
          <Link2 className="size-4" />
        </span>
        <Input
          className="pl-8"
          id={linkInputId}
          onBlur={() => submitUrl(linkInput)}
          onChange={(e) => setLinkInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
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
          placeholder="https://..."
          type="url"
          value={linkInput}
        />
        {isParsing && (
          <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />
        )}
      </div>
    </div>
  );
}
