"use client";

import { useDndContext } from "@dnd-kit/core";
import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { StateConfig } from "@kompose/state/config";
import { useStateConfig } from "@kompose/state/config";
import { errorMessage, isRefused } from "@kompose/state/errors";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { scheduleDays } from "@kompose/state/schedule-days";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  CalendarClock,
  CalendarDays,
  Check,
  Ellipsis,
  Inbox,
  ListChecks,
  Sun,
  Sunrise,
  Tag,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { ComponentProps } from "react";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import type { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { hotkeyOptions } from "@/components/hotkeys/calendar-hotkeys";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { TagSubmenu } from "@/components/tags/tag-submenu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  useContextMenuActions,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { focusTaskList, listedTaskIds } from "@/hooks/use-list-keys";
import { dropRowsAtom, keepRowsAtom } from "@/hooks/use-toggle-done";
import { formatPlainDate, pickerDateToTemporal } from "@/lib/temporal-utils";
import {
  askSelectedAtom,
  selectedTaskIdsAtom,
  toggleTaskSelectedAtom,
} from "@/state/task-selection";

/** More names than this are a count: "12 of 60 tasks". */
const MAX_NAMED = 3;

function Action({
  label,
  ...props
}: { label: string } & ComponentProps<"button">) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          // In a narrow list with large text these give way before the count.
          className="text-muted-foreground size-8 min-w-5 shrink-[9999]"
          size="icon"
          variant="ghost"
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Saves each task on its own, as one step for Undo. Says once which ones
 * failed, and offers to send those again that can still go through.
 */
async function saveAll(
  notifyError: StateConfig["notifyError"],
  verb: string,
  sent: Task[],
  save: (task: Task) => Promise<unknown>
) {
  const results = await Promise.allSettled(sent.map(save));
  const failed = results.flatMap((result, at) => {
    const task = sent[at];
    return task && result.status === "rejected"
      ? [{ reason: result.reason, task }]
      : [];
  });
  const [first] = failed;
  if (!first) {
    return;
  }
  const { reason } = first;
  const title = `Couldn't ${verb} ${
    failed.length > MAX_NAMED
      ? `${failed.length} of ${sent.length} tasks`
      : failed.map(({ task }) => `“${task.title || "(No title)"}”`).join(", ")
  }`;
  // What the server refused, it would refuse again.
  const again = failed.filter((failure) => !isRefused(failure.reason));
  if (again.length > 0) {
    const tasks = again.map(({ task }) => task);
    notifyError?.(reason, {
      title,
      tryAgain: () => saveAll(notifyError, verb, tasks, save),
    });
  } else {
    notifyError?.(
      new Error(`${title}. ${errorMessage(reason)}`, { cause: reason })
    );
  }
}

function useSelectedTaskActions() {
  const { notifyError } = useStateConfig();
  const { deleteTask, updateTask } = useTaskMutations();
  const { data: allTasks = [] } = useTasksQuery();
  const [selectedIds, setSelected] = useAtom(selectedTaskIdsAtom);
  const dropRows = useSetAtom(dropRowsAtom);
  const keepRows = useSetAtom(keepRowsAtom);
  const timeZone = useAtomValue(timezoneAtom);

  const tasks = allTasks.filter(({ id }) => selectedIds.has(id));
  const todo = tasks.filter(({ status }) => status !== "done");
  const isAllDone = todo.length === 0;

  const focusList = () => focusTaskList({ preventScroll: true });
  const end = () => {
    setSelected([]);
    focusList();
  };

  function updateAll(
    verb: string,
    changing: Task[],
    changesOf: (task: Task) => TaskChanges
  ) {
    end();
    const together = uuidv7();
    saveAll(notifyError, verb, changing, (task) =>
      updateTask.mutateAsync({
        failureMessage: null,
        id: task.id,
        // One question for each task would be too many.
        moveSubtasksInside: true,
        offersUndo: together,
        scope: "this",
        task: changesOf(task),
      })
    );
  }

  function toggleDone() {
    const changing = isAllDone ? tasks : todo;
    for (const { id } of changing) {
      keepRows(id);
    }
    updateAll(isAllDone ? "change" : "complete", changing, () => ({
      status: isAllDone ? "todo" : "done",
    }));
  }

  /** What is done stays on its day. */
  function schedule(startDate: Temporal.PlainDate | null) {
    // Subtasks last: each has to fit inside its task's new dates.
    const inOrder = todo.toSorted(
      (a, b) =>
        Number(a.parentTaskId !== null) - Number(b.parentTaskId !== null)
    );
    updateAll("move", inOrder, (task) =>
      changesForDay(task, startDate, timeZone)
    );
  }

  const isOnAll = (tagId: string) =>
    tasks.every(({ tags }) => tags.some(({ id }) => id === tagId));

  /** Puts the tag on every task, or takes it off when all have it. */
  function toggleTag(tagId: string) {
    const isTakenOff = isOnAll(tagId);
    updateAll(
      "change",
      isTakenOff
        ? tasks
        : tasks.filter(({ tags }) => tags.every(({ id }) => id !== tagId)),
      ({ tags }) => {
        const others = tags.map(({ id }) => id).filter((id) => id !== tagId);
        return { tagIds: isTakenOff ? others : [...others, tagId] };
      }
    );
  }

  function deleteAll() {
    end();
    const together = uuidv7();
    for (const { id } of tasks) {
      dropRows(id);
    }
    // A subtask goes with its parent, whose Undo brings it back. Its own
    // delete could fail after that and take it out of the Undo.
    const sent = tasks.filter(
      ({ parentTaskId }) => !(parentTaskId && selectedIds.has(parentTaskId))
    );
    saveAll(notifyError, "delete", sent, ({ id }) =>
      deleteTask.mutateAsync({
        failureMessage: null,
        id,
        offersUndo: together,
        scope: "this",
      })
    );
  }

  const haveOtherSubtasks = allTasks.some(
    ({ id, parentTaskId }) =>
      parentTaskId && selectedIds.has(parentTaskId) && !selectedIds.has(id)
  );
  return {
    deleteAll,
    end,
    focusList,
    haveOtherSubtasks,
    isAllDone,
    isOnAll,
    schedule,
    tasks,
    todo,
    toggleDone,
    toggleTag,
  };
}

/** A selected row's right-click menu: what one task's has, for all of them. */
export function SelectedTaskMenu({ taskId }: { taskId: string }) {
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();
  return (
    <ContextMenuContent
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus(event);
        if (!event.defaultPrevented) {
          // The row it was opened on can have left the list.
          event.preventDefault();
          focusTaskList({ preventScroll: true });
        }
      }}
    >
      {/* On its own, so it reads the selection only while the menu is open. */}
      <SelectedTaskMenuItems afterClose={afterClose} taskId={taskId} />
    </ContextMenuContent>
  );
}

function SelectedTaskMenuItems({
  afterClose,
  taskId,
}: {
  afterClose: ReturnType<typeof useContextMenuActions>["afterClose"];
  taskId: string;
}) {
  const { isAllDone, isOnAll, schedule, todo, toggleDone, toggleTag } =
    useSelectedTaskActions();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const ask = useSetAtom(askSelectedAtom);
  const toggleSelected = useSetAtom(toggleTaskSelectedAtom);
  const canMoveTo = (date: Temporal.PlainDate | null) =>
    todo.some(
      (task) =>
        String(task.startDate) !== String(date) ||
        // Planned for today, with a time that's over.
        (task.startTime &&
          changesForDay(task, date, timeZone).startTime === null)
    );
  const moves = [
    {
      Icon: Sun,
      isShown: canMoveTo(today),
      label: "Do today",
      onSelect: () => schedule(today),
    },
    {
      Icon: Sunrise,
      isShown: canMoveTo(today.add({ days: 1 })),
      label: "Do tomorrow",
      onSelect: () => schedule(today.add({ days: 1 })),
    },
    {
      Icon: CalendarDays,
      isShown: !isAllDone,
      label: "Pick a date…",
      onSelect: afterClose(() => ask("day")),
    },
    {
      Icon: Inbox,
      isShown: canMoveTo(null),
      label: "Move to Inbox",
      onSelect: () => schedule(null),
    },
  ];
  return (
    <>
      <ContextMenuItem onSelect={toggleDone}>
        {isAllDone ? <Undo2 /> : <Check />}
        {isAllDone ? "Mark as not done" : "Mark as done"}
      </ContextMenuItem>
      {moves
        .filter(({ isShown }) => isShown)
        .map(({ Icon, label, onSelect }) => (
          <ContextMenuItem key={label} onSelect={onSelect}>
            <Icon />
            {label}
          </ContextMenuItem>
        ))}
      <TagSubmenu isOn={isOnAll} onToggle={toggleTag} />
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => toggleSelected(taskId)}>
        <ListChecks />
        Deselect
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={afterClose(() => ask("delete"))}
        variant="destructive"
      >
        <Trash2 />
        Delete
      </ContextMenuItem>
    </>
  );
}

/** Near days by name, then the month. */
function ScheduleContent({
  onPick,
}: {
  onPick: (date: Temporal.PlainDate | null) => void;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  return (
    <PopoverContent
      align="end"
      className="w-auto gap-0 p-0"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // A click outside gives it to what it opens.
        if (document.activeElement === document.body) {
          focusTaskList({ preventScroll: true });
        }
      }}
    >
      <div className="flex flex-col border-b p-1">
        {scheduleDays(today).map(({ date, label }) => (
          <Button
            className="justify-between font-normal"
            key={label}
            onClick={() => onPick(date)}
            onKeyDown={(event) => {
              // As in a menu, but Tab stops at each day, too.
              const next = {
                ArrowDown: event.currentTarget.nextElementSibling,
                ArrowUp: event.currentTarget.previousElementSibling,
              }[event.key];
              if (next instanceof HTMLElement) {
                event.preventDefault();
                next.focus();
              }
            }}
            variant="ghost"
          >
            {label}
            {date ? (
              <span className="text-muted-foreground">
                {formatPlainDate(date, {
                  day: "numeric",
                  month: "short",
                  weekday: "short",
                })}
              </span>
            ) : null}
          </Button>
        ))}
      </div>
      <Calendar
        mode="single"
        onSelect={(date) => onPick(pickerDateToTemporal(date))}
        required
        selected={undefined}
      />
    </PopoverContent>
  );
}

/** Asks for a section's tasks' new day, with them selected meanwhile. */
export function RescheduleButton({
  taskIds,
  ...props
}: { taskIds: string[] } & ComponentProps<typeof Button>) {
  const { schedule } = useSelectedTaskActions();
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  /** While it's open, what was selected before. */
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  return (
    <Popover
      onOpenChange={(open) => {
        setBefore(open ? selected : null);
        setSelected(open ? taskIds : [...(before ?? [])]);
      }}
      open={before !== null}
    >
      <PopoverTrigger asChild>
        <Button {...props}>Reschedule</Button>
      </PopoverTrigger>
      <ScheduleContent
        onPick={(date) => {
          setBefore(null);
          schedule(date);
        }}
      />
    </Popover>
  );
}

/** In the list's heading while tasks are selected, for all of them at once. */
export function SelectedTaskActions() {
  const {
    deleteAll,
    end,
    focusList,
    haveOtherSubtasks,
    isAllDone,
    isOnAll,
    schedule,
    tasks,
    toggleDone,
    toggleTag,
  } = useSelectedTaskActions();
  const { tagsQuery } = useTags();
  const setSelected = useSetAtom(selectedTaskIdsAtom);
  const [asks, ask] = useAtom(askSelectedAtom);
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();

  const repeating = tasks.filter(({ seriesMasterId }) => seriesMasterId);

  const selectAll = () => setSelected(listedTaskIds());
  // While a task is dragged, Escape only puts it back.
  const { active } = useDndContext();
  useHotkeys("escape", end, { ...hotkeyOptions, enabled: !active });
  useHotkeys("mod+a", selectAll, { ...hotkeyOptions, preventDefault: true });

  return (
    <>
      {/* Not last: "+" takes that place at once, and a double click would press it. */}
      <Action label="Clear selection" onClick={end}>
        <X />
      </Action>
      <Action
        label={isAllDone ? "Mark as not done" : "Mark as done"}
        onClick={toggleDone}
      >
        {isAllDone ? <Undo2 /> : <Check />}
      </Action>
      <Popover
        onOpenChange={(open) => ask(open ? "day" : null)}
        open={asks === "day" && !isAllDone}
      >
        <PopoverTrigger asChild>
          <Action disabled={isAllDone} label="Schedule">
            <CalendarClock />
          </Action>
        </PopoverTrigger>
        <ScheduleContent onPick={schedule} />
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Action label="More">
            <Ellipsis />
          </Action>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-auto"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <DropdownMenuItem onSelect={selectAll}>
            <ListChecks />
            Select all
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={!tagsQuery.data?.length}>
              <Tag />
              Tag
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) max-w-60 overflow-y-auto">
              {tagsQuery.data?.map((tag) => (
                <DropdownMenuCheckboxItem
                  checked={isOnAll(tag.id)}
                  key={tag.id}
                  onSelect={() => {
                    toggleTag(tag.id);
                    // The closing menu takes the focus from the list again.
                    afterClose(focusList)();
                  }}
                >
                  <TagGlyph tag={tag} />
                  <span className="truncate">{tag.name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem
            onSelect={afterClose(() => ask("delete"))}
            variant="destructive"
          >
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        onOpenChange={(open) => ask(open ? "delete" : null)}
        open={asks === "delete"}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusList();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="wrap-anywhere">
              Delete{" "}
              {tasks.length === 1
                ? `“${tasks[0].title || "(No title)"}”`
                : `${tasks.length} tasks`}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {haveOtherSubtasks
                ? "Subtasks are deleted with their task. "
                : null}
              {repeating.length < tasks.length
                ? "You can undo this right after. "
                : null}
              {repeating.length > 0
                ? "A repeating task loses only this occurrence, for good."
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={deleteAll}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
