import type {
  ChecklistItem,
  LinkMeta,
  Task,
  TaskRecurrence,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { changedFields, repeatDays } from "@kompose/api/routers/task/series";
import {
  commandBarOpenAtom,
  commandBarTaskOpenRequestAtom,
} from "@kompose/state/atoms/command-bar";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { NEW_TAG_KEY } from "@kompose/state/atoms/tags";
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
import { formatDue, formatDuration } from "@kompose/state/temporal-utils";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useIsMutating } from "@tanstack/react-query";
import { useAtom, useAtomValue } from "jotai";
import {
  CalendarCheck,
  CalendarClock,
  ChevronLeft,
  CircleDashed,
  Link2,
  Loader2,
  Plus,
  Repeat,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { ComponentProps, ReactNode, RefObject } from "react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import {
  EDITOR_BODY,
  EDITOR_FIELD,
  EditorFooter,
  EditorLine,
  EditorTitle,
  EditorValue,
  HUNG,
  rowsOf,
  useLineOrWord,
} from "@/components/editor-line";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { TagPicker } from "@/components/tags/tag-picker";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { holdTop, useEditorPlace } from "@/hooks/use-editor-place";
import {
  bringIntoView,
  isInQuestion,
  returnFocus,
} from "@/lib/popover-trigger";
import { temporalToPickerDate } from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import { cn } from "@/lib/utils";
import type {
  CalendarCreateFormInterop,
  CalendarCreateHandover,
  CalendarCreateSharedFields,
} from "../calendar/event-creation/create-form-shared";
import {
  taskStartFromSharedFields,
  useShowNewItem,
} from "../calendar/event-creation/create-form-shared";
import { TaskDeleteQuestion } from "./task-delete-question";
import { taskReadingAfterEdits } from "./task-reading";
import { TaskRepeat } from "./task-repeat";
import { TaskSteps } from "./task-steps";
import { TaskTime, WhenPicker } from "./task-time-section";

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

const REPEAT_NEEDS_START = "Pick a start date to repeat this task.";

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
    durationMinutes: values.durationMinutes,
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
  // Where its row or block was when it opened. That can move under the open
  // editor, as when one of its subtasks is ticked.
  const [openedAt, setOpenedAt] = useState<DOMRect | null>(null);
  const [openRequest, setOpenRequest] = useAtom(commandBarTaskOpenRequestAtom);
  const matchesOpenRequest =
    openRequest?.taskId === task.id && openRequest.target === surface;
  const open = openedAt !== null || matchesOpenRequest;

  // The task's parent or one of its subtasks, opened from this editor and
  // shown over the task's own form, which keeps its unsaved edits underneath.
  const [overId, setOverId] = useState<string | null>(null);
  // Every row and block has an editor, so a closed one reads no more of the
  // list than this: it would be drawn again whenever any task changed.
  const { data: over } = useTasksQuery({
    select: (tasks) => tasks.find((other) => other.id === overId),
  });

  const close = () => {
    setOpenedAt(null);
    setOverId(null);
  };
  const contentRef = useRef<HTMLDivElement>(null);
  // When one form takes another's place, the focus would go with the old one,
  // and the next letters would be the calendar's shortcuts.
  const showTask = (id: string) => {
    contentRef.current?.focus();
    setOpenedAt((rect) => rect && holdTop(rect, contentRef.current));
    setOverId(id === task.id ? null : id);
  };
  const shownForm = () =>
    contentRef.current?.querySelector<HTMLFormElement>("form:not([hidden])");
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
        aria-label={(over ?? task).title || "Task"}
        className="max-h-(--radix-popover-content-available-height) w-[400px] max-w-[calc(100vw-16px)] gap-0 p-0"
        collisionPadding={8}
        data-editor=""
        onCloseAutoFocus={(e) => returnFocus(e, triggerRef.current)}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          // Leaving its field adds a link that's only typed.
          flushSync(() => contentRef.current?.focus());
          shownForm()?.requestSubmit();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          // A question about the save of a form shown over the task's own
          // takes the focus. The words in the form underneath stay.
          if (!isInQuestion(e.target)) {
            // A press on empty hours leaves the focus here, so a link that's
            // only typed isn't added yet.
            if (contentRef.current?.matches(":focus-within")) {
              flushSync(() => contentRef.current?.focus());
            }
            shownForm()?.requestSubmit();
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
          hidden={over !== undefined}
          key={task.id}
          onClose={() => {
            close();
            // A question about the save gives the focus back to what has it.
            // Not after a press on another task, whose editor has it by now.
            if (contentRef.current?.contains(document.activeElement)) {
              triggerRef.current?.focus({ preventScroll: true });
            }
          }}
          onShowTask={showTask}
          open={open && !over}
          task={task}
        />
        {over ? (
          <TaskEditForm
            editorRef={contentRef}
            hidden={false}
            key={over.id}
            onClose={() => showTask(task.id)}
            onShowTask={showTask}
            open={open}
            task={over}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The task as it is now, with its parent and subtasks. A hook, so the compiler
 * keeps each search while the fields beside it are typed in.
 */
function useTaskFamily(initialTask: Task) {
  const { data: tasks = [] } = useTasksQuery();
  const task = tasks.find(({ id }) => id === initialTask.id) ?? initialTask;
  return {
    parent: tasks.find(({ id }) => id === task.parentTaskId),
    subtasks: tasks.filter(({ parentTaskId }) => parentTaskId === task.id),
    task,
  };
}

/** Edits a task: Save, Mark done and Delete, with the scope question for a series. */
function TaskEditForm({
  editorRef,
  hidden,
  task: initialTask,
  onClose,
  onShowTask,
  open,
}: {
  task: Task;
  /** Another form is shown over it. */
  hidden: boolean;
  onClose: () => void;
  /** Show a subtask, or the parent, in the editor. */
  onShowTask: (taskId: string) => void;
  editorRef: RefObject<HTMLDivElement | null>;
  /** Open and shown, so its keys work. */
  open: boolean;
}) {
  const committed = useRef(false);
  const { createTask, deleteTask, updateTask, updateTaskOrAsk } =
    useTaskMutations();
  // The grid pins the trigger's layout while editing. Checklist saves and
  // schedule changes still need the latest task.
  const { parent, subtasks, task } = useTaskFamily(initialTask);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagScopeDialog, setShowTagScopeDialog] = useState(false);
  // Only what's changed here. The other fields show the task as it is now.
  const [edits, setEdits] = useState<Partial<TaskFormValues>>({});
  useKeepGridLayout(onClose, hidden || Object.keys(edits).length > 0);
  const values = { ...draftFromTask(task), ...edits };
  const { dueDate, durationMinutes, recurrence, startDate, startTime } = values;
  const hasBlocks = task.blocks.length > 0;
  // With the time and repeat shown, saved or not.
  const shown = hasBlocks
    ? task
    : { ...task, durationMinutes, recurrence, startDate, startTime };
  const adding = useAddTime(shown, parent);
  const formRef = useRef<HTMLFormElement>(null);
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

  // Delete hotkey - only active when popover is open, skips text inputs
  // Uses "backspace" for Mac compatibility (Mac's delete key = backspace)
  useHotkeys(
    "backspace, delete",
    (e) => {
      const { target } = e;
      if (
        !(target instanceof Element) ||
        // One that can't be saved stays open under the next.
        !editorRef.current?.contains(target) ||
        target.closest("[data-steps]")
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
      enabled: shortcutsEnabled,
    },
    [shortcutsEnabled]
  );

  // One day of a repeat can be without a date, in the Inbox.
  const datesError =
    edits.recurrence && !startDate
      ? REPEAT_NEEDS_START
      : parent &&
        outsideParent({ blocks: task.blocks, dueDate, startDate }, parent);
  // The save would miss a tag that's still being made.
  const isMakingTag = useIsMutating({ mutationKey: NEW_TAG_KEY }) > 0;
  const saveBlocked = Boolean(datesError) || isMakingTag;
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

  // Radix tells of a press outside once the pressed button has done its work.
  // Another list in the sidebar has taken the row away by then, and this too.
  const saveUnsaved = useEffectEvent(() => {
    const changes = editedFields(task, values);
    if (
      !(committed.current || saveBlocked) &&
      changes.title !== "" &&
      Object.keys(changes).length > 0
    ) {
      updateTaskOrAsk({
        id: task.id,
        scope: scopeToAsk(task, changes) ?? "this",
        task: changes,
      });
    }
  });
  useEffect(() => () => saveUnsaved(), []);

  // Put back as it was, a field is no edit.
  const change = (changed: Partial<TaskFormValues>) =>
    setEdits((current) =>
      changedFields(draftFromTask(task), { ...current, ...changed })
    );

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
      change({ checklist });
    }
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
      enabled: shortcutsEnabled,
      enableOnFormTags: true,
    },
    [shortcutsEnabled]
  );

  return (
    <form
      className="flex min-h-0 flex-col"
      hidden={hidden}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      ref={formRef}
    >
      <div className={EDITOR_BODY}>
        {parent ? (
          <EditorLine icon={<ChevronLeft />}>
            <EditorValue
              className="text-muted-foreground truncate"
              onClick={() => onShowTask(parent.id)}
            >
              In {parent.title || "(No title)"}
            </EditorValue>
          </EditorLine>
        ) : null}
        <TaskFields
          canRepeat={!(task.parentTaskId || hasBlocks) && subtasks.length === 0}
          circle={
            <Checkbox
              aria-label="Done"
              checked={task.status === "done"}
              className="absolute top-1 -left-7 rounded-full after:-inset-1.5"
              disabled={saveBlocked}
              onCheckedChange={(checked) => {
                if (formRef.current?.reportValidity()) {
                  save(checked ? "done" : "todo");
                }
              }}
              title={
                task.status === "done"
                  ? "Mark not done and close"
                  : "Mark done and close"
              }
            />
          }
          datesError={datesError}
          hasSteps={values.checklist.length + subtasks.length > 0}
          isDone={task.status === "done"}
          needsTitle={"title" in edits}
          onChange={change}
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
          steps={
            <TaskSteps
              items={values.checklist}
              onArrange={arrangeChecklist}
              onChange={(checklist) => change({ checklist })}
              onMakeSubtask={
                canHaveSubtasks
                  ? (item, day, checklist) =>
                      showWhileSaving(setEdits, {
                        before: edits.checklist,
                        item,
                        sent: checklist,
                        write: createTask.mutateAsync({
                          parentChecklist: checklist,
                          parentTaskId: task.id,
                          startDate: day,
                          status: item.done ? "done" : "todo",
                          title: item.text,
                        }),
                      })
                  : undefined
              }
              onOpen={onShowTask}
              parent={task}
              subtasks={subtasks}
            />
          }
          time={
            <TaskTime
              adding={adding}
              parent={parent}
              task={shown}
              when={
                <TaskWhen
                  newRepeat={edits.recurrence}
                  onChange={change}
                  values={values}
                />
              }
            />
          }
          values={values}
        />
      </div>
      <EditorFooter
        onCancel={() => {
          // The focus goes back to the row, and leaving saves.
          committed.current = true;
          onClose();
        }}
        saveDisabled={saveBlocked}
        saveLabel="Save"
      >
        <AlertDialog
          onOpenChange={setShowDeleteConfirm}
          open={showDeleteConfirm}
        >
          <AlertDialogTrigger asChild>
            <Button
              aria-label="Delete task"
              className="text-muted-foreground hover:text-destructive -ml-1.5"
              size="icon"
              title="Delete"
              type="button"
              variant="ghost"
            >
              <Trash2 />
            </Button>
          </AlertDialogTrigger>
          <TaskDeleteQuestion
            isRecurring={isRecurring}
            // Opened with Backspace, focus goes back to the editor it came
            // from. Opened from the icon, it returns to the icon, as a dialog
            // should.
            onCloseAutoFocus={(e) => {
              if (!deleteFromKeyRef.current) {
                return;
              }
              e.preventDefault();
              deleteFromKeyRef.current = false;
              editorRef.current?.focus();
            }}
            onDelete={(scope) => {
              if (!committed.current) {
                committed.current = true;
                onClose();
                deleteTask.mutate({ id: task.id, scope });
              }
            }}
            taskId={task.id}
          />
        </AlertDialog>
      </EditorFooter>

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

/** A new task, in the dialog or in the calendar's create popover. */
export function TaskCreateForm({
  createInteropRef,
  initialValues,
  onClose,
  showsNewItem,
}: {
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
  initialValues: Partial<TaskFormValues>;
  /** On Cancel, and once it's added. */
  onClose: () => void;
  /** Draws the task it would make in the days. False behind another tab. */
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
    const read =
      parsed &&
      taskReadingAfterEdits(
        parsed,
        edits,
        // "At 3pm" is on the day the task is added on, not today.
        edits.startDate ?? initial.startDate ?? undefined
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
    const title = resolvedTitle(values, read);
    return { values, title };
  }
  const { values, title } = resolveDraft(magic.parse.task);
  useShowNewItem(showsNewItem, {
    ...getSharedFieldsFromTaskValues(values),
    title,
  });
  const savedTitle =
    magic.parse.status === "reading" &&
    magic.parse.task?.title === magic.parse.task?.text
      ? text
      : title;
  const titleNoteId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const change = (changed: Partial<TaskFormValues>) =>
    setEdits((current) => ({ ...current, ...changed }));

  const datesError =
    values.recurrence && !values.startDate ? REPEAT_NEEDS_START : null;
  // The save would miss a tag that's still being made.
  const isMakingTag = useIsMutating({ mutationKey: NEW_TAG_KEY }) > 0;
  const saveBlocked = datesError !== null || isMakingTag;

  function create(parsed: ParsedTask | null) {
    const final = resolveDraft(parsed);
    createTask.mutate({
      ...final.values,
      description: final.values.description.trim() || null,
      title: final.title,
    });
  }

  function submit() {
    if (submitted.current || saveBlocked) {
      return;
    }
    submitted.current = true;
    if (magic.parse.status === "done") {
      create(magic.parse.task);
    } else {
      void magic.resolve().then(create);
    }
    onClose();
  }

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      formRef.current?.requestSubmit();
    },
    // Not behind the command bar, where the key is meant for what's in it.
    { enabled: showsNewItem !== false && !isBarOpen, enableOnFormTags: true },
    [isBarOpen, showsNewItem]
  );
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields({ setByHand, ...fields }: CalendarCreateHandover) {
      const next = buildTaskCreateValues({
        // An event has none to hand over, so the task keeps its own.
        checklist: values.checklist,
        title: fields.title,
        description: fields.description,
        ...taskStartFromSharedFields(fields),
        durationMinutes: fields.durationMinutes,
      });
      setInitial(next);
      setEdits({
        ...(setByHand.startDate && { startDate: next.startDate }),
        ...(setByHand.startTime && { startTime: next.startTime }),
        ...(setByHand.durationMinutes && {
          durationMinutes: next.durationMinutes,
        }),
      });
    },
    getSharedFields: () => ({
      ...getSharedFieldsFromTaskValues(values),
      setByHand: {
        durationMinutes: edits.durationMinutes !== undefined,
        // Cleared, an event still starts somewhere.
        startDate: Boolean(edits.startDate),
        startTime: Boolean(edits.startTime),
      },
    }),
    leave() {
      // Leaving its field adds a link that's only typed. After a press on
      // another item, the focus is in that one's editor and stays there.
      flushSync(() =>
        formRef.current?.querySelector<HTMLElement>(":focus")?.blur()
      );
      if (formRef.current?.querySelector("textarea:invalid")) {
        onClose();
      } else {
        formRef.current?.requestSubmit();
      }
    },
  }));

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      ref={formRef}
    >
      <div className={EDITOR_BODY}>
        <TaskFields
          circle={
            <span aria-hidden className={cn(HUNG, "h-6")}>
              <CircleDashed />
            </span>
          }
          datesError={datesError}
          hasSteps={values.checklist.length > 0}
          isReadingLinks={linkQueries.some((query) => query.isPending)}
          onChange={change}
          steps={
            <TaskSteps
              items={values.checklist}
              onChange={(checklist) => change({ checklist })}
            />
          }
          time={
            <EditorLine icon={<CalendarClock />}>
              <TaskWhen
                newRepeat={values.recurrence}
                onChange={change}
                values={values}
              />
            </EditorLine>
          }
          titleNoteId={titleNoteId}
          values={values}
        />
      </div>
      <EditorFooter
        onCancel={onClose}
        saveDisabled={saveBlocked}
        saveLabel="Add"
      >
        <p
          className="text-muted-foreground min-w-0 flex-1 truncate text-xs"
          id={titleNoteId}
          title={savedTitle}
        >
          {savedTitle === text ? null : (
            <>
              Saves as <span className="text-foreground">“{savedTitle}”</span>
            </>
          )}
        </p>
      </EditorFooter>
    </form>
  );
}

/** What both forms show, from the title to the words for what isn't set. */
function TaskFields({
  canRepeat = true,
  circle,
  datesError,
  hasSteps,
  isDone,
  isReadingLinks,
  needsTitle = true,
  onChange,
  onLinkRead,
  steps,
  time,
  titleNoteId,
  values,
}: {
  /** False for a subtask, and a task with subtasks or blocks: none may repeat. */
  canRepeat?: boolean;
  /** In the margin before the title. */
  circle: ReactNode;
  /** Why the dates can't be saved, under them. */
  datesError?: string | null;
  /** Without any, they're a word until it's pressed. */
  hasSteps: boolean;
  isDone?: boolean;
  /** A link was added to a new task, and its page isn't read yet. */
  isReadingLinks?: boolean;
  /** False for a task that was saved without a title. */
  needsTitle?: boolean;
  onChange: (changed: Partial<TaskFormValues>) => void;
  /** What's behind an added link. A new task's links are read by its form. */
  onLinkRead?: (url: string, meta: LinkMeta, isFirstLink: boolean) => void;
  steps: ReactNode;
  time: ReactNode;
  /** What says how a new task's typed title is saved. */
  titleNoteId?: string;
  values: TaskFormValues;
}) {
  const { parseLink } = useTaskMutations();
  const today = useAtomValue(todayPlainDateAtom);
  const { dueDate, links, recurrence } = values;
  // Once shown, they stay, with the last one removed too.
  const [showsSteps, setShowsSteps] = useState(hasSteps);
  const [isAddingLink, setIsAddingLink] = useState(false);
  const tags = useLineOrWord(values.tagIds.length > 0);
  const repeat = useLineOrWord(recurrence !== null);

  function addLink(url: string) {
    if (links.some((link) => link.url === url)) {
      return;
    }
    // Insert an unknown placeholder immediately so the link
    // is persisted even if the user saves before parse completes.
    const placeholder: LinkMeta = {
      fetchedAt: new Date().toISOString(),
      provider: "unknown",
      url,
    };
    onChange({ links: dedupeLinks([...links, placeholder]) });
    if (onLinkRead) {
      // mutate()'s onSuccess fires only for the latest call, so a second link
      // would leave the first a placeholder. A failed parse keeps it too.
      parseLink
        .mutateAsync(url)
        .then((meta) => onLinkRead(url, meta, links.length === 0))
        .catch(() => undefined);
    }
  }

  // A line once it's set, and until then a word after the lines. One array,
  // so that what's pressed is still there when its word becomes a line.
  const fields = [
    {
      field: (
        <DatePicker
          noneLabel={dueDate ? "No due date" : undefined}
          onChange={(day) => onChange({ dueDate: day })}
          value={dueDate}
        >
          <EditorValue
            className={cn(
              !dueDate && "text-muted-foreground",
              dueDate &&
                !isDone &&
                Temporal.PlainDate.compare(dueDate, today) < 0 &&
                "text-destructive"
            )}
          >
            {dueDate ? formatDue(dueDate, today) : "Due date"}
          </EditorValue>
        </DatePicker>
      ),
      icon: <CalendarCheck />,
      isSet: dueDate !== null,
      key: "due",
    },
    {
      field:
        showsSteps || hasSteps ? (
          <div className="w-full py-2">{steps}</div>
        ) : (
          <EditorValue
            className="text-muted-foreground"
            onClick={() => setShowsSteps(true)}
          >
            Steps
          </EditorValue>
        ),
      isSet: showsSteps || hasSteps,
      key: "steps",
    },
    ...(canRepeat
      ? [
          {
            field: (
              <TaskRepeat
                isOpen={repeat.isOpen}
                isSet={repeat.hasLine}
                onChange={onChange}
                onOpenChange={repeat.onOpenChange}
                values={values}
              />
            ),
            icon: <Repeat />,
            isSet: repeat.hasLine,
            key: "repeat",
          },
        ]
      : []),
    {
      field: (
        <TagPicker
          onChange={(tagIds) => onChange({ tagIds })}
          onOpenChange={tags.onOpenChange}
          value={values.tagIds}
        />
      ),
      icon: <Tag />,
      isSet: tags.hasLine,
      key: "tags",
    },
  ];

  return (
    <>
      <div className="relative">
        {circle}
        <EditorTitle
          example={titleNoteId && TASK_TITLE_EXAMPLE}
          noteId={titleNoteId}
          onChange={(title) => onChange({ title })}
          // A link can name it.
          required={needsTitle && links.length === 0}
          value={values.title}
        />
        <textarea
          aria-label="Notes"
          className={cn(EDITOR_FIELD, "mt-1 max-h-48 py-1")}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Notes"
          rows={rowsOf(values.description)}
          value={values.description}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        {time}
        {datesError ? (
          <p className="text-destructive w-full pb-1.5 text-xs" role="alert">
            {datesError}
          </p>
        ) : null}
        {[
          ...fields
            .filter(({ isSet }) => isSet)
            .map(({ field, icon, key }) => (
              <EditorLine icon={icon} key={key}>
                {field}
              </EditorLine>
            )),
          ...links.map((link) => (
            <LinkLine
              isReading={
                link.provider === "unknown" &&
                !link.title &&
                (isReadingLinks ?? parseLink.isPending)
              }
              key={link.url}
              link={link}
              onRemove={() =>
                onChange({
                  links: links.filter(({ url }) => url !== link.url),
                })
              }
            />
          )),
          isAddingLink ? (
            <EditorLine icon={<Link2 />} key="new-link">
              <LinkField
                onAdd={(url, isLeaving) => {
                  addLink(url);
                  setIsAddingLink(!isLeaving);
                }}
              />
            </EditorLine>
          ) : null,
          // The words start a line of their own, under it.
          <EditorLine className="h-0" icon={<Plus />} key="plus" />,
          ...fields
            .filter(({ isSet }) => !isSet)
            .map(({ field, key }) => (
              <EditorLine className="w-auto" key={key}>
                {field}
              </EditorLine>
            )),
          <EditorValue
            className="text-muted-foreground"
            key="link"
            onClick={() => setIsAddingLink(true)}
          >
            Link
          </EditorValue>,
        ]}
      </div>
    </>
  );
}

function TaskWhen({
  newRepeat,
  onChange,
  values: { durationMinutes, recurrence, startDate, startTime },
}: Pick<ComponentProps<typeof TaskFields>, "onChange" | "values"> & {
  /** One that isn't saved yet: saving moves the task to its first day. */
  newRepeat?: TaskRecurrence | null;
}) {
  const [firstDay = startDate] =
    newRepeat && startDate ? repeatDays(newRepeat, startDate) : [];
  return (
    <WhenPicker
      canBeEmpty
      durationMinutes={durationMinutes}
      onChange={(changed) =>
        onChange({
          ...changed,
          // A repeat can't end before it starts.
          ...(changed.startDate &&
            recurrence?.until &&
            Temporal.PlainDate.compare(changed.startDate, recurrence.until) >
              0 && {
              recurrence: {
                ...recurrence,
                until: changed.startDate.toString(),
              },
            }),
        })
      }
      startDate={firstDay}
      startTime={startTime}
    />
  );
}

/** A link, to press for its page: "Lunch spots · YouTube · 12m". */
function LinkLine({
  isReading,
  link,
  onRemove,
}: {
  isReading: boolean;
  link: LinkMeta;
  onRemove: () => void;
}) {
  const title = getLinkTitle(link);
  const minutes = getLinkDurationMinutes(link);
  const words = getLinkWordCount(link);
  const LinkIcon = isReading ? Loader2 : Link2;
  return (
    <EditorLine
      className="group/link flex-nowrap"
      icon={
        link.thumbnailUrl ? (
          <img
            alt=""
            className="size-5 max-w-none rounded-sm object-cover"
            height={20}
            loading="lazy"
            src={link.thumbnailUrl}
            width={20}
          />
        ) : (
          <LinkIcon className={cn(isReading && "animate-spin")} />
        )
      }
    >
      <a
        className="hover:bg-muted focus-visible:ring-ring/60 -ml-1.5 flex min-h-7 min-w-0 items-center gap-2 rounded-md px-1.5 outline-none focus-visible:ring-2"
        href={link.url}
        rel="noopener noreferrer"
        target="_blank"
      >
        <span className="truncate">{title}</span>
        {/* Gives way first. */}
        <span className="text-muted-foreground shrink-999 truncate text-xs">
          {[
            // A page's title doesn't say where it is.
            link.provider === "unknown"
              ? link.title &&
                getLinkTitle({ ...link, title: undefined }).split("/", 1)[0]
              : getProviderLabel(link.provider),
            minutes !== null && formatDuration(minutes),
            words !== null && `${words.toLocaleString()} words`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </a>
      <button
        aria-label={`Remove ${title}`}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 ml-auto flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-0 outline-none group-hover/link:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 pointer-coarse:opacity-100"
        onClick={onRemove}
        title="Remove"
        type="button"
      >
        <X className="size-3.5" />
      </button>
    </EditorLine>
  );
}

function LinkField({
  onAdd,
}: {
  /** `isLeaving` when it's added by a press elsewhere. */
  onAdd: (url: string, isLeaving: boolean) => void;
}) {
  const [typed, setTyped] = useState("");
  /** Leaves the field ready for the next, as a step does. */
  const add = (url: string, field: HTMLInputElement) => {
    flushSync(() => {
      onAdd(url, false);
      setTyped("");
    });
    field.scrollIntoView({ block: "nearest" });
  };
  return (
    <input
      aria-label="Link"
      autoFocus
      className={cn(EDITOR_FIELD, "h-7")}
      onBlur={() => {
        const url = webAddress(typed);
        if (url) {
          onAdd(url, true);
        }
      }}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter") {
          return;
        }
        const url = webAddress(typed);
        if (url) {
          e.preventDefault();
          add(url, e.currentTarget);
        } else if (typed) {
          e.preventDefault();
          e.currentTarget.reportValidity();
        }
      }}
      onPaste={(e) => {
        const pasted = e.clipboardData.getData("text/plain");
        // A whole one: "page.html" can be the rest of what's typed.
        if (webAddress(pasted) === pasted.trim()) {
          e.preventDefault();
          add(pasted.trim(), e.currentTarget);
        }
      }}
      placeholder="Paste or type a link"
      type="url"
      value={typed}
    />
  );
}
