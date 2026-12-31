import type {
  ChecklistItem,
  DeleteScope,
  LinkMeta,
  Task,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { changedFields } from "@kompose/api/routers/task/series";
import { clampSubtaskDate } from "@kompose/api/routers/task/subtasks";
import {
  commandBarOpenAtom,
  commandBarTaskOpenRequestAtom,
} from "@kompose/state/atoms/command-bar";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { savesAtOnce, showWhileSaving } from "@kompose/state/checklist";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  useAddTime,
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import {
  dedupeLinks,
  getLinkDurationMinutes,
  getLinkTitle,
  getLinkWordCount,
  getProviderLabel,
  webAddress,
} from "@kompose/state/link-meta-utils";
import {
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { outsideParent } from "@kompose/state/subtasks";
import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  draftFromTask,
  editedFields,
  NEW_TASK_MINUTES,
  newTaskValues,
  resolvedLinkFields,
  resolvedTitle,
  TASK_TITLE_EXAMPLE,
  withReading,
} from "@kompose/state/task-reading";
import { scopeToAsk } from "@kompose/state/task-recurrence";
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
import type { ComponentProps, ReactNode, RefObject } from "react";
import {
  useCallback,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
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
  PopoverAnchor,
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
import { holdTop, useEditorPlace } from "@/hooks/use-editor-place";
import { bringIntoView, returnFocus } from "@/lib/popover-trigger";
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
import {
  taskStartFromSharedFields,
  useShowNewItem,
} from "../calendar/event-creation/create-form-shared";
import { Label } from "../ui/label";
import { RecurrenceEditor } from "./recurrence-editor";
import { TaskChecklist } from "./task-checklist";
import { TaskDeleteQuestion } from "./task-delete-question";
import { taskReadingAfterEdits } from "./task-reading";
import { SubtaskParentLink, TaskSubtasks } from "./task-subtasks";
import { TaskTimeSection } from "./task-time-section";

interface TaskEditPopoverProps {
  /** Holds the `PopoverTrigger`. */
  children: ReactNode;
  /**
   * Where a search result opens this editor. Null for a block that isn't
   * the one search opens: a task has an editor on each of its blocks.
   */
  surface: "calendar" | "sidebar" | null;
  task: Task;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

function buildTaskCreateValues(
  initialValues: Partial<TaskFormValues>
): TaskFormValues {
  const initialDuration = initialValues.durationMinutes;
  return {
    ...newTaskValues(),
    ...initialValues,
    durationMinutes:
      typeof initialDuration === "number" && initialDuration > 0
        ? Math.round(initialDuration)
        : NEW_TASK_MINUTES,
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
        : NEW_TASK_MINUTES,
    startDate: values.startDate ? temporalToPickerDate(values.startDate) : null,
    startTime: values.startTime?.toString({ smallestUnit: "minute" }) ?? "",
    title: values.title,
  };
}

/** See documents/task-popover.md for Save/Cancel and creation-popover behavior. */
export function TaskEditPopover({
  task,
  children,
  surface,
  triggerRef,
}: TaskEditPopoverProps) {
  // Where its row or block was when it opened, which holds the open editor.
  const [openedAt, setOpenedAt] = useState<DOMRect | null>(null);
  const [openRequest, setOpenRequest] = useAtom(commandBarTaskOpenRequestAtom);
  const matchesOpenRequest =
    openRequest?.taskId === task.id && openRequest.target === surface;
  const open = openedAt !== null || matchesOpenRequest;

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

  const close = () => {
    setOpenedAt(null);
    setOverId(null);
    setIsAddingSubtask(false);
  };
  const contentRef = useRef<HTMLDivElement>(null);
  /** Before another form takes the place of the one that's shown. */
  const keepTop = () =>
    setOpenedAt((rect) => rect && holdTop(rect, contentRef.current));
  // When one form takes another's place, the focus would go with the old one,
  // and the next letters would be the calendar's shortcuts.
  const showTask = (id: string) => {
    contentRef.current?.focus();
    keepTop();
    setOverId(id === task.id ? null : id);
  };
  const showNewSubtask = (isShown: boolean) => {
    keepTop();
    flushSync(() => setIsAddingSubtask(isShown));
    contentRef.current
      ?.querySelector<HTMLElement>(
        `form:not([hidden]) ${isShown ? "input" : "[data-add-subtask]"}`
      )
      ?.focus();
  };
  const place = useEditorPlace(open, triggerRef);

  return (
    <Popover open={open}>
      {/* The button has a popover of its own: with an anchor in it, Radix
          would build the button of every row twice. */}
      <Popover
        onOpenChange={(nextOpen) => {
          if (nextOpen && triggerRef.current) {
            setOpenedAt(triggerRef.current.getBoundingClientRect());
          }
        }}
        open={open}
      >
        {children}
      </Popover>
      {openedAt ? (
        <PopoverAnchor
          virtualRef={{ current: { getBoundingClientRect: () => openedAt } }}
        />
      ) : null}
      <PopoverContent
        align="start"
        className={cn(
          "max-h-(--radix-popover-content-available-height) w-[360px] max-w-[calc(100vw-16px)] gap-0 p-0",
          isAddingSubtask && "gap-3 overflow-y-auto p-4"
        )}
        collisionPadding={8}
        data-editor=""
        onCloseAutoFocus={(e) => returnFocus(e, triggerRef.current)}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          // Back to the form underneath, if any.
          if (isAddingSubtask) {
            showNewSubtask(false);
          } else if (over) {
            showTask(task.id);
          } else {
            close();
          }
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          // A question about the save of a form shown over the task's own
          // takes the focus. The words in the form underneath stay.
          if (!(e.target as Element).closest('[role="alertdialog"]')) {
            close();
          }
        }}
        onOpenAutoFocus={(event) => {
          // Focus moves into the editor, so Tab reaches its fields, but not to
          // the title: there Backspace would edit it instead of deleting the task.
          event.preventDefault();
          contentRef.current?.focus();
          if (matchesOpenRequest && triggerRef.current) {
            // Opened from search, the task can be scrolled out of its list or
            // the calendar's hours.
            bringIntoView(triggerRef.current);
            setOpenedAt(triggerRef.current.getBoundingClientRect());
            setOpenRequest(null);
          }
        }}
        ref={contentRef}
        // A smaller window leaves the row's old place outside it.
        sticky="always"
        {...place}
      >
        <TaskEditForm
          editorRef={contentRef}
          hidden={over !== undefined || isAddingSubtask}
          key={task.id}
          onAddSubtask={() => showNewSubtask(true)}
          onClose={() => {
            close();
            // A question about the save gives the focus back to what has it.
            triggerRef.current?.focus({ preventScroll: true });
          }}
          onShowTask={showTask}
          open={open && !over && !isAddingSubtask}
          task={task}
        />
        {over ? (
          <TaskEditForm
            editorRef={contentRef}
            hidden={isAddingSubtask}
            key={over.id}
            onAddSubtask={() => showNewSubtask(true)}
            onClose={() => showTask(task.id)}
            onShowTask={showTask}
            open={open && !isAddingSubtask}
            task={over}
          />
        ) : null}
        {isAddingSubtask ? (
          <>
            <SubtaskParentLink
              onOpen={() => showNewSubtask(false)}
              parent={shown}
            />
            <TaskCreateForm
              // Starts today, or on the nearest day inside the parent's dates.
              initialValues={{
                startDate: clampSubtaskDate(today, shown),
              }}
              onCreated={() => showNewSubtask(false)}
              parent={shown}
            />
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * A button under a form. Leaving "Add a link" or "Add item" adds a row with
 * what's typed there. On the way down, a press would push the button away and
 * miss it, so it takes the focus as it's let go.
 */
function FooterButton(props: ComponentProps<typeof Button>) {
  return (
    <Button
      onClickCapture={({ currentTarget }) =>
        flushSync(() => currentTarget.focus())
      }
      onMouseDown={(event) => event.preventDefault()}
      type="button"
      {...props}
    />
  );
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
      <FooterButton onClick={onCancel} size="sm" variant="ghost">
        Cancel
      </FooterButton>
      <FooterButton disabled={saveBlocked} onClick={onSave} size="sm">
        Save
      </FooterButton>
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
    <FooterButton
      disabled={disabled}
      onClick={onClick}
      size="sm"
      variant="outline"
    >
      {isDone ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />}
      {isDone ? "Mark not done" : "Mark done"}
    </FooterButton>
  );
}

/** Edits a task: Save, Mark done and Delete, with the scope question for a series. */
function TaskEditForm({
  editorRef,
  hidden,
  task: initialTask,
  onAddSubtask,
  onClose,
  onShowTask,
  open,
}: {
  task: Task;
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
  const subtasks = (tasksQuery.data ?? []).filter(
    (other) => other.parentTaskId === task.id
  );
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagScopeDialog, setShowTagScopeDialog] = useState(false);
  // Only what's changed here. The other fields show the task as it is now.
  const [edits, setEdits] = useState<Partial<TaskFormValues>>({});
  useKeepGridLayout(onClose, hidden || Object.keys(edits).length > 0);
  const values = { ...draftFromTask(task), ...edits };
  const { dueDate, durationMinutes, recurrence, startDate, startTime } = values;
  // With the time and repeat shown, saved or not.
  const shown =
    task.blocks.length > 0
      ? task
      : { ...task, durationMinutes, recurrence, startDate, startTime };
  const adding = useAddTime(shown, parent);
  const shortcutsEnabled =
    open &&
    !showTagScopeDialog &&
    !showDeleteConfirm &&
    // Add time, which isn't there for a repeating task.
    !(adding.block && !recurrence);
  const [tagScope, setTagScope] = useState<UpdateScope>("this");
  /** The status to save with the edits, also after the scope dialog. */
  const statusRef = useRef<"done" | "todo">(undefined);
  const isRecurring = task.seriesMasterId !== null;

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
      if (target.closest("[data-checklist]")) {
        return;
      }
      e.preventDefault();
      deleteFromKeyRef.current = true;
      setShowDeleteConfirm(true);
    },
    // Not behind a dialog over the editor, where it would delete the task
    // out from under the question being asked.
    {
      enabled: shortcutsEnabled,
    },
    [shortcutsEnabled]
  );

  const datesError = parent
    ? outsideParent({ blocks: task.blocks, dueDate, startDate }, parent)
    : null;
  const saveBlocked = Boolean(recurrence && !startDate) || datesError !== null;
  // One level deep, and a repeating task has no subtasks.
  const canHaveSubtasks = !(task.parentTaskId || isRecurring || recurrence);

  /** The edits, plus any status change. */
  const changesToSave = () =>
    editedFields(task, {
      ...values,
      ...(statusRef.current && { status: statusRef.current }),
    });

  /** Save them and close immediately. */
  const commitUpdate = (scope: UpdateScope) => {
    if (committed.current) {
      return;
    }
    committed.current = true;
    const changes = changesToSave();
    if (Object.keys(changes).length > 0) {
      updateTaskOrAsk({ id: task.id, scope, task: changes });
    }
    onClose();
  };

  /** Save through the scope question when the task repeats. */
  const save = (status?: "done" | "todo") => {
    if (saveBlocked) {
      return;
    }
    statusRef.current = status;
    const asked = scopeToAsk(task, changesToSave());
    if (asked) {
      setTagScope(asked);
      setShowTagScopeDialog(true);
      return;
    }
    commitUpdate("this");
  };

  function setField<K extends keyof TaskFormValues>(
    name: K,
    value: TaskFormValues[K]
  ) {
    // A value put back as it was is an edit no more.
    setEdits((current) =>
      changedFields(draftFromTask(task), { ...current, [name]: value })
    );
  }

  const arrangeChecklist = (checklist: ChecklistItem[]) => {
    if (savesAtOnce(task, values.checklist, checklist)) {
      showWhileSaving(setEdits, {
        sent: checklist,
        write: updateTask.mutateAsync({
          id: task.id,
          scope: "this",
          task: { checklist },
        }),
      });
    } else {
      setField("checklist", checklist);
    }
  };

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      save();
    },
    // Not behind a dialog over the editor, where it would re-ask and drop
    // the choice made in it.
    {
      enabled: shortcutsEnabled,
      enableOnFormTags: true,
    },
    [save, shortcutsEnabled]
  );

  return (
    <form
      className="flex min-h-0 flex-col"
      hidden={hidden}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="space-y-3 overflow-y-auto p-4">
        {parent ? (
          <SubtaskParentLink onOpen={onShowTask} parent={parent} />
        ) : null}
        <TaskFields
          canRepeat={
            !task.parentTaskId &&
            subtasks.length === 0 &&
            task.blocks.length === 0
          }
          datesError={datesError}
          hasBlocks={task.blocks.length > 0}
          onArrangeChecklist={arrangeChecklist}
          onLinkRead={(url, meta, isFirstLink) =>
            setEdits((current) => ({
              ...current,
              ...resolvedLinkFields({
                ...values,
                ...current,
                isFirstLink,
                meta,
                url,
              }),
            }))
          }
          onMakeSubtask={
            canHaveSubtasks
              ? (item, checklist) => {
                  showWhileSaving(setEdits, {
                    before: edits.checklist,
                    item,
                    sent: checklist,
                    write: createTask.mutateAsync({
                      parentChecklist: checklist,
                      parentTaskId: task.id,
                      status: item.done ? "done" : "todo",
                      title: item.text,
                    }),
                  });
                  // The item's row goes, and the focus with it.
                  editorRef.current?.focus();
                }
              : undefined
          }
          setField={setField}
          subtasks={
            canHaveSubtasks ? (
              <TaskSubtasks
                onAdd={onAddSubtask}
                onOpen={onShowTask}
                parent={task}
                subtasks={subtasks}
              />
            ) : null
          }
          timeSection={
            <TaskTimeSection adding={adding} parent={parent} task={shown} />
          }
          values={values}
        />
      </div>
      {/* Wraps rather than clipping Save if the labels grow (larger text). */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3">
        <AlertDialog
          onOpenChange={setShowDeleteConfirm}
          open={showDeleteConfirm}
        >
          {/* An icon, so Delete, Mark done, Cancel and Save fit one row
                in the 360px editor. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <AlertDialogTrigger asChild>
                <FooterButton
                  aria-label="Delete task"
                  className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  size="icon-sm"
                  variant="outline"
                >
                  <Trash2 className="size-3.5" />
                </FooterButton>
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
          onClick={() => save(task.status === "done" ? "todo" : "done")}
        />
        <TaskEditorCloseActions
          onCancel={onClose}
          onSave={() => save()}
          saveBlocked={saveBlocked}
        />
      </div>

      <RecurrenceScopeDialog
        description={SCOPE_DIALOG_COPY.saveTask.description}
        onConfirm={() => commitUpdate(tagScope)}
        onOpenChange={setShowTagScopeDialog}
        onValueChange={setTagScope}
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
  parent,
  showsNewItem,
}: {
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
  initialValues: Partial<TaskFormValues>;
  submitRef?: React.Ref<() => boolean>;
  onCreated?: () => void;
  /** Makes the task a subtask of this one, inside its dates. */
  parent?: Task;
  /** Draws the task it would make in the days. */
  showsNewItem?: boolean;
}) {
  const submitted = useRef(false);
  const isBarOpen = useAtomValue(commandBarOpenAtom);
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
    const title = resolvedTitle(values, read);
    return { values, title };
  }
  const { values, title } = resolveDraft(magic.parse.task);
  useShowNewItem(showsNewItem, {
    ...getSharedFieldsFromTaskValues(values),
    title,
  });
  const datesError = parent
    ? outsideParent({ ...values, blocks: [] }, parent)
    : null;
  const blocked =
    Boolean(values.recurrence && !values.startDate) || datesError !== null;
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
    // Not behind the command bar, where the key is meant for what's in it.
    { enabled: Boolean(onCreated) && !isBarOpen, enableOnFormTags: true },
    [isBarOpen, submit]
  );
  useImperativeHandle(submitRef, () => submit);
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields(fields: CalendarCreateSharedFields) {
      setInitial(
        buildTaskCreateValues({
          // An event has none to hand over, so the task keeps its own.
          checklist: values.checklist,
          title: fields.title,
          description: fields.description,
          ...taskStartFromSharedFields(fields),
          durationMinutes: fields.durationMinutes,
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
        canRepeat={!parent}
        datesError={datesError}
        loadingLinks={linkQueries.some((query) => query.isPending)}
        savedTitle={
          magic.parse.status === "reading" &&
          magic.parse.task?.title === magic.parse.task?.text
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
          <FooterButton disabled={!canCreate} type="submit">
            Create
          </FooterButton>
        </div>
      )}
    </form>
  );
}

/** Under a new task's title, as on the phone. */
function titleNote(typed: string, saved: string): ReactNode {
  if (!(typed || saved)) {
    return `Try “${TASK_TITLE_EXAMPLE}”`;
  }
  return saved === typed ? null : (
    <>
      Saves as <span className="text-foreground">“{saved}”</span>
    </>
  );
}

function TaskFields({
  canRepeat,
  datesError,
  hasBlocks = false,
  onArrangeChecklist,
  onMakeSubtask,
  values,
  setField,
  savedTitle,
  loadingLinks,
  onLinkRead,
  subtasks,
  timeSection,
}: {
  /** False for a subtask, and a task with subtasks or blocks: none may repeat. */
  canRepeat: boolean;
  /** Why the dates can't be saved, under them. */
  datesError: string | null;
  /** The task is scheduled by its blocks: no start or length of its own. */
  hasBlocks?: boolean;
  values: TaskFormValues;
  setField: <K extends keyof TaskFormValues>(
    name: K,
    value: TaskFormValues[K]
  ) => void;
  onArrangeChecklist?: (checklist: ChecklistItem[]) => void;
  /** Make a subtask titled as an item, which leaves the list: `items` stay. */
  onMakeSubtask?: (item: ChecklistItem, items: ChecklistItem[]) => void;
  savedTitle?: string;
  loadingLinks?: boolean;
  /** What's behind an added link. A new task's links are read by its form. */
  onLinkRead?: (url: string, meta: LinkMeta, isFirstLink: boolean) => void;
  /** The task's subtasks, under its notes. */
  subtasks?: ReactNode;
  timeSection?: ReactNode;
}) {
  const { parseLink } = useTaskMutations();
  const titleNoteId = useId();
  const setChecklist = (next: ChecklistItem[]) => setField("checklist", next);
  const { startDate, startTime, dueDate, durationMinutes, links, recurrence } =
    values;
  return (
    <>
      <div>
        <Input
          aria-describedby={savedTitle === undefined ? undefined : titleNoteId}
          onChange={(e) => setField("title", e.target.value)}
          placeholder="Task title"
          // It would underline "monday" and "8am" in a new task, which are read
          // as its time.
          spellCheck={savedTitle === undefined ? undefined : false}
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
        items={values.checklist}
        onArrange={onArrangeChecklist ?? setChecklist}
        onChange={setChecklist}
        onMakeSubtask={onMakeSubtask}
      />

      <Textarea
        aria-label="Notes"
        onChange={(e) => setField("description", e.target.value)}
        placeholder="Add details..."
        value={values.description}
      />
      {subtasks}

      <Separator />

      {/* Row 1: Start date, time, duration (calendar scheduling) */}
      <div
        className={cn(
          "grid grid-cols-[2fr_1fr_1fr] gap-2",
          hasBlocks && "hidden"
        )}
      >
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
            setField("startTime", Temporal.PlainTime.from(time))
          }
          value={startTime?.toString({ smallestUnit: "minute" }) ?? ""}
        />
        <DurationPicker
          onChange={(minutes) => setField("durationMinutes", minutes)}
          value={durationMinutes}
        />
      </div>

      {timeSection}
      <div className={cn("grid gap-2", canRepeat && "grid-cols-2")}>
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
            onChange={(value) => setField("recurrence", value)}
            referenceDate={startDate}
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

          if (!onLinkRead) {
            return;
          }
          // mutate()'s onSuccess fires only for the latest call, so a second link
          // would leave the first a placeholder. A failed parse keeps it too.
          parseLink
            .mutateAsync(url)
            .then((meta) => onLinkRead(url, meta, isFirstLink))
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
  onRemove: () => void;
}) {
  const title = getLinkTitle(meta);
  const label = getProviderLabel(meta.provider);
  const durationMinutes = getLinkDurationMinutes(meta);
  const wordCount = getLinkWordCount(meta);

  return (
    <div className="group bg-muted/50 flex items-start gap-2 rounded-md border p-2">
      {meta.thumbnailUrl && (
        <img
          alt=""
          className="size-10 shrink-0 rounded object-cover"
          height={40}
          loading="lazy"
          src={meta.thumbnailUrl}
          width={40}
        />
      )}
      <button
        className="min-w-0 flex-1 cursor-pointer space-y-0.5 text-left"
        onClick={() => window.open(meta.url, "_blank", "noopener,noreferrer")}
        type="button"
      >
        <p className="truncate text-xs font-medium">{title}</p>
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          <span>{label}</span>
          {durationMinutes !== null && <span>{durationMinutes}m</span>}
          {wordCount !== null && (
            <span>{wordCount.toLocaleString()} words</span>
          )}
        </div>
      </button>
      <button
        aria-label={`Remove ${title}`}
        className="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onRemove}
        type="button"
      >
        <XCircle className="size-4" />
      </button>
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

  const submitUrl = (typed: string) => {
    const url = webAddress(typed);
    if (!url) {
      return;
    }
    if (links.every((link) => link.url !== url)) {
      onAddLink(url);
    }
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
            const pasted = e.clipboardData.getData("text/plain");
            // A whole one: "page.html" can be the rest of what's typed.
            if (webAddress(pasted) === pasted.trim()) {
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
