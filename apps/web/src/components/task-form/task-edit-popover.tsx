"use client";

import type {
  DeleteScope,
  LinkMeta,
  TaskRecurrence,
  TaskSelectDecoded,
  TaskUpdateDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { readChecklist, withNotes } from "@kompose/state/checklist";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasks } from "@kompose/state/hooks/use-tasks";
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
import { canMoveSlot, withEditedSlot } from "@kompose/state/task-blocks";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { resolvedTitle, withReading } from "@kompose/state/task-reading";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
  resolveTaskRecurrenceForEditor,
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
import type { ReactElement, RefObject } from "react";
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
import { useForm } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { TagPicker } from "@/components/tags/tag-picker";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { DurationPicker } from "@/components/ui/duration-picker";
import { Input } from "@/components/ui/input";
import {
  Popover,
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
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import { cn } from "@/lib/utils";
import { isNarrowViewportAtom } from "@/state/sidebar";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../calendar/event-creation/create-form-shared";
import { Label } from "../ui/label";
import { RecurrenceEditor } from "./recurrence-editor";
import { TaskChecklist } from "./task-checklist";
import { TaskDeleteQuestion } from "./task-delete-question";
import { taskReadingAfterEdits } from "./task-reading";
import { TaskTimeSection } from "./task-time-section";
import { useAskWorkedBeforeDone, workedQuestionAtom } from "./worked-question";

interface TaskEditPopoverProps {
  align?: "start" | "center" | "end";
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  /**
   * Where a search result opens this editor. Null on a copy search shouldn't
   * open, so one result opens one editor.
   */
  surface: "calendar" | "sidebar" | null;
  task: TaskSelectDecoded;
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
  task: TaskSelectDecoded,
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
  side = "right",
  align = "start",
}: TaskEditPopoverProps) {
  const [open, setOpen] = useState(false);
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  const [openRequest, setOpenRequest] = useAtom(commandBarTaskOpenRequestAtom);
  const matchesOpenRequest =
    openRequest?.taskId === task.id && openRequest.target === surface;

  const handleCancel = useCallback(() => {
    setOpen(false);
  }, []);
  const contentRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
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
        align={align}
        className="max-h-(--radix-popover-content-available-height) w-[360px] max-w-[calc(100vw-16px)] space-y-3 overflow-y-auto p-4"
        collisionPadding={8}
        data-editor=""
        // React would bubble it to the task's own menu (`TaskActionMenu`),
        // the editor's parent in React's tree; the browser's menu stays.
        onContextMenu={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          handleCancel();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          // Mark done can ask whether the last block was worked, in a
          // dialog of its own (WorkedQuestion); Cancel there returns here.
          if (
            e.target instanceof Element &&
            e.target.closest('[role="alertdialog"]')
          ) {
            return;
          }
          handleCancel();
        }}
        onOpenAutoFocus={handleOpenAutoFocus}
        ref={contentRef}
        // A phone has no room beside the task, and Radix only slides a side
        // placement up or down, so the editor opens below it instead.
        side={isNarrow ? "bottom" : side}
      >
        <TaskEditForm
          editorRef={contentRef}
          key={task.id}
          onClose={handleCancel}
          open={open}
          task={task}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * A move or resize while the editor is open updates its times, keeping any
 * other unsaved edits, so Save can't write the old times back.
 */
function useSyncedSchedule(
  task: TaskSelectDecoded,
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
  onSave,
  saveBlocked,
}: {
  onCancel: () => void;
  onSave: () => void;
  /** The form can't be saved as is; the form says why. */
  saveBlocked: boolean;
}) {
  return (
    <div className="ml-auto flex gap-2">
      <Button onClick={onCancel} size="sm" type="button" variant="ghost">
        Cancel
      </Button>
      <Button disabled={saveBlocked} onClick={onSave} size="sm" type="button">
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
  task: initialTask,
  onClose,
  open,
}: {
  task: TaskSelectDecoded;
  onClose: () => void;
  editorRef: RefObject<HTMLDivElement | null>;
  open: boolean;
}) {
  useKeepGridLayout();
  const committed = useRef(false);
  const { updateTask, deleteTask, tasksQuery } = useTasks();
  // The grid pins the trigger's layout while editing. Checklist saves and
  // schedule changes still need the latest task.
  const task = useMemo(
    () =>
      tasksQuery.data?.find((item) => item.id === initialTask.id) ??
      initialTask,
    [initialTask, tasksQuery.data]
  );
  const askWorked = useAskWorkedBeforeDone();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagScopeDialog, setShowTagScopeDialog] = useState(false);
  // The editor's keys wait while a question is over it: they would act
  // without the answer, and drop the choice made in it.
  const askingWorked = useAtomValue(workedQuestionAtom).open;
  const behindQuestion =
    showTagScopeDialog || showDeleteConfirm || askingWorked;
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
    { enabled: open && !behindQuestion },
    [open, behindQuestion]
  );

  const form = useForm<TaskFormValues>({
    defaultValues: buildTaskEditValues(task, resolvedRecurrence),
  });
  const {
    setValue,
    handleSubmit,
    getValues,
    formState: { isDirty },
  } = form;

  useSyncedSchedule(task, setValue);

  const shown = form.watch();
  const repeatBlocked = Boolean(shown.recurrence && !shown.startDate);

  /** Save the edits, plus any status change, and close immediately. */
  const commitUpdate = useCallback(
    (
      values: TaskFormValues,
      scope: UpdateScope,
      extra: Partial<TaskUpdateDecoded> = {}
    ) => {
      if (committed.current) {
        return;
      }
      committed.current = true;
      const normalizedDuration =
        Number.isFinite(values.durationMinutes) && values.durationMinutes > 0
          ? Math.round(values.durationMinutes)
          : (task.durationMinutes ?? 30);
      const slot = {
        durationMinutes: normalizedDuration,
        startDate: values.startDate,
        startTime: values.startTime,
      };
      // The slot goes only when edited: a block's choice can move a split
      // task's slot on the server before the editor hears of it, and
      // sending the one shown would move it back.
      const slotEdited = haveTaskCoreFieldsChanged({
        next: { ...task, ...slot },
        previous: task,
      });

      const saved = updateTask.mutateAsync({
        id: task.id,
        scope,
        task: {
          // Trimmed as on the phone: notes typed like a checklist item lose
          // the blank line that kept them notes, and become checklist items.
          description: values.description.trim() || null,
          dueDate: values.dueDate,
          links: values.links,
          recurrence: values.recurrence,
          tagIds: values.tagIds,
          ...(slotEdited ? slot : {}),
          title: values.title.trim(),
          ...extra,
        },
      });
      // `useTasks` has shown a failure.
      saved.catch(() => undefined);
      onClose();
      return saved;
    },
    [onClose, task, updateTask]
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
        isSeriesMaster: task.seriesMasterId === task.id,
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
      if (values.recurrence && !values.startDate) {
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
    [askScope, commitUpdate, scopeDecisionFor]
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
      askWorked(task, () => {
        committed.current = true;
        updateTask.mutate({ id: task.id, scope: "this", task: { status } });
        onClose();
      });
      return;
    }
    if (decision.action === "prompt") {
      pendingUpdateRef.current = values;
      pendingStatusRef.current = status;
      askScope(decision.defaultScope);
      return;
    }
    askWorked(withEditedSlot(task, values), () =>
      commitUpdate(values, decision.scope, { status })
    );
  }, [
    askWorked,
    commitUpdate,
    getValues,
    isDirty,
    onClose,
    scopeDecisionFor,
    task,
    updateTask,
    askScope,
  ]);

  // Add time, Split and a block's choice over edits close the editor, as
  // Save does, saving its edits first: the write acts on the task as saved,
  // so it waits for the save and is dropped if the save fails. None is
  // offered on a repeating task, so no scope applies.
  const commitThen = useCallback(
    (write: () => void) => {
      if (committed.current) {
        return;
      }
      if (isDirty) {
        commitUpdate(getValues(), "this")?.then(write, () => undefined);
        return;
      }
      committed.current = true;
      onClose();
      write();
    },
    [commitUpdate, getValues, isDirty, onClose]
  );

  const handleSaveClick = useCallback(
    () => submit(getValues()),
    [getValues, submit]
  );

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
      handleSaveClick();
    },
    { enabled: open && !behindQuestion, enableOnFormTags: true },
    [handleSaveClick, open, behindQuestion]
  );

  return (
    <form className="space-y-3" onSubmit={handleSubmit(submit)}>
      <TaskFields
        editForm={form}
        isSplit={task.blocks.length > 0}
        onArrangeChecklist={arrangeChecklist}
        setField={(name, value) => setValue(name, value, { shouldDirty: true })}
        slotLocked={!canMoveSlot(task)}
        values={shown}
      />

      {/* As the form shows it: Add time, Split and the blocks start from
          unsaved edits, which `commitThen` saves first. */}
      <TaskTimeSection
        commitThen={commitThen}
        isDirty={isDirty}
        task={{ ...withEditedSlot(task, shown), recurrence: shown.recurrence }}
      />

      <Separator />
      {/* Wraps rather than clipping Save if the labels grow (larger text). */}
      <div className="flex flex-wrap items-center gap-2">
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
          />
        </AlertDialog>
        <TaskDoneButton
          disabled={repeatBlocked}
          isDone={task.status === "done"}
          onClick={handleToggleDone}
        />
        <TaskEditorCloseActions
          onCancel={onClose}
          onSave={handleSaveClick}
          saveBlocked={repeatBlocked}
        />
      </div>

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
  initialValues,
  submitRef,
  onCreated,
}: {
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
  initialValues: Partial<TaskFormValues>;
  submitRef?: React.Ref<() => boolean>;
  onCreated?: () => void;
}) {
  const submitted = useRef(false);
  const { createTask } = useTasks();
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
    const read = parsed && taskReadingAfterEdits(parsed, edits);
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
  const blocked = Boolean(values.recurrence && !values.startDate);
  const canCreate = Boolean(text || values.links.length) && !blocked;

  function submit() {
    if (!canCreate || submitted.current) {
      return !blocked;
    }
    submitted.current = true;
    function create(parsed: ParsedTask | null) {
      const final = resolveDraft(parsed);
      createTask.mutate({
        ...final.values,
        description: final.values.description.trim() || null,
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
    { enabled: Boolean(onCreated), enableOnFormTags: true },
    [submit]
  );
  useImperativeHandle(submitRef, () => submit);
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
        submit();
      }}
    >
      <TaskFields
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
      {onCreated && (
        <div className="flex justify-end">
          <Button disabled={!canCreate} type="submit">
            Create
          </Button>
        </div>
      )}
    </form>
  );
}

function TaskFields({
  isSplit = false,
  slotLocked = false,
  onArrangeChecklist,
  values,
  setField,
  savedTitle,
  loadingLinks,
  editForm,
}: {
  /** A split task is unscheduled by deleting its blocks, not by clearing its date. */
  isSplit?: boolean;
  /**
   * Every block of a split task is confirmed, so its date, time and length
   * can't move: Add time plans more.
   */
  slotLocked?: boolean;
  values: TaskFormValues;
  setField: <K extends keyof TaskFormValues>(
    name: K,
    value: FieldPathValue<TaskFormValues, K>
  ) => void;
  onArrangeChecklist?: (description: string) => void;
  savedTitle?: string;
  loadingLinks?: boolean;
  editForm?: UseFormReturn<TaskFormValues>;
}) {
  const { parseLink } = useTasks();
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
        <Input
          onChange={(e) => setField("title", e.target.value)}
          placeholder="Task title"
          value={values.title}
        />
        {savedTitle !== undefined && (
          <p
            className="text-muted-foreground h-5 truncate pt-1 text-xs"
            title={savedTitle}
          >
            {/* A capital letter alone isn't worth a line, as on the phone. */}
            {savedTitle &&
            savedTitle.toLowerCase() !== values.title.trim().toLowerCase()
              ? `Saves as ${savedTitle}`
              : null}
          </p>
        )}
      </div>
      <TaskChecklist
        description={description}
        onArrange={onArrangeChecklist ?? setDescription}
        onChange={setDescription}
      />

      <Textarea
        aria-label="Notes"
        onChange={(e) => setDescription(withNotes(description, e.target.value))}
        placeholder="Add details..."
        value={readChecklist(description).notes}
      />

      <Separator />

      {/* Row 1: Start date, time, duration (calendar scheduling) */}
      <div className="grid grid-cols-[2fr_1fr_1fr] gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              className={cn(
                "justify-start gap-2 text-left text-xs font-medium",
                !startDate && "text-muted-foreground"
              )}
              disabled={slotLocked}
              variant="outline"
            >
              <CalendarClock className="size-4 shrink-0" />
              <span className="truncate">
                {startDate
                  ? // A split task's slot is its next open block's.
                    `${isSplit ? "Next block" : "Start"}: ${formatPlainDate(
                      startDate,
                      {
                        day: "numeric",
                        month: "short",
                      }
                    )}`
                  : "Schedule"}
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              onSelect={(date) => {
                // Clicking the chosen day clears it; a split task's blocks
                // keep their days.
                if (!date && isSplit) {
                  return;
                }
                const start = date ? pickerDateToTemporal(date) : null;
                setField("startDate", start);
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
              selected={startDate ? temporalToPickerDate(startDate) : undefined}
            />
            {startDate && !isSplit && (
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
          disabled={slotLocked}
          onChange={(time) =>
            setField("startTime", time ? Temporal.PlainTime.from(time) : null)
          }
          value={startTime?.toString({ smallestUnit: "minute" }) ?? ""}
        />
        <DurationPicker
          disabled={slotLocked}
          onChange={(minutes) => setField("durationMinutes", minutes)}
          value={durationMinutes}
        />
      </div>

      {/* Row 2: Due date and Recurrence */}
      <div className="grid grid-cols-2 gap-2">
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

        <RecurrenceEditor
          // The server refuses a repeat on a split task.
          disabled={isSplit}
          onChange={(value) => setField("recurrence", value)}
          referenceDate={startDate}
          value={recurrence}
        />
      </div>
      {recurrence && !startDate ? (
        <p className="text-destructive text-xs">
          Pick a start date to repeat this task.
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
                if (duration !== null && !slotLocked) {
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
          className="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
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
