"use client";

import { useDndContext } from "@dnd-kit/core";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useSaveTogether } from "@kompose/state/hooks/use-save-together";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { scheduleDays } from "@kompose/state/schedule-days";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  CalendarClock,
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
import { useHotkeys } from "react-hotkeys-hook";
import type { Temporal } from "temporal-polyfill";
import { hotkeyOptions } from "@/components/hotkeys/calendar-hotkeys";
import { TagGlyph } from "@/components/tags/tag-glyph";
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
  askDeleteSelectedAtom,
  selectedTaskIdsAtom,
  toggleTaskSelectedAtom,
} from "@/state/task-selection";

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

function useSelectedTaskActions() {
  const { deleteTogether, updateTogether } = useSaveTogether();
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

  function toggleDone() {
    const changing = isAllDone ? tasks : todo;
    for (const { id } of changing) {
      keepRows(id);
    }
    end();
    updateTogether(isAllDone ? "change" : "complete", changing, () => ({
      status: isAllDone ? "todo" : "done",
    }));
  }

  /** What is done stays on its day. */
  function schedule(startDate: Temporal.PlainDate | null) {
    end();
    updateTogether("move", todo, (task) =>
      changesForDay(task, startDate, timeZone)
    );
  }

  const isOnAll = (tagId: string) =>
    tasks.every(({ tags }) => tags.some(({ id }) => id === tagId));

  /** Puts the tag on every task, or takes it off when all have it. */
  function toggleTag(tagId: string) {
    const isTakenOff = isOnAll(tagId);
    end();
    updateTogether(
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
    for (const { id } of tasks) {
      dropRows(id);
    }
    deleteTogether(tasks);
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
  const { isAllDone, schedule, todo, toggleDone } = useSelectedTaskActions();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const days = [
    { date: today, Icon: Sun, label: "Do today" },
    { date: today.add({ days: 1 }), Icon: Sunrise, label: "Do tomorrow" },
    { date: null, Icon: Inbox, label: "Move to Inbox" },
  ];
  const askDelete = useSetAtom(askDeleteSelectedAtom);
  const toggleSelected = useSetAtom(toggleTaskSelectedAtom);
  return (
    <>
      <ContextMenuItem onSelect={toggleDone}>
        {isAllDone ? <Undo2 /> : <Check />}
        {isAllDone ? "Mark as not done" : "Mark as done"}
      </ContextMenuItem>
      {days
        .filter(({ date }) =>
          todo.some(
            (task) =>
              String(task.startDate) !== String(date) ||
              // Planned for today, with a time that's over.
              (task.startTime &&
                changesForDay(task, date, timeZone).startTime === null)
          )
        )
        .map(({ date, Icon, label }) => (
          <ContextMenuItem key={label} onSelect={() => schedule(date)}>
            <Icon />
            {label}
          </ContextMenuItem>
        ))}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => toggleSelected(taskId)}>
        <ListChecks />
        Deselect
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={afterClose(() => askDelete(true))}
        variant="destructive"
      >
        <Trash2 />
        Delete
      </ContextMenuItem>
    </>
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
  const today = useAtomValue(todayPlainDateAtom);
  const setSelected = useSetAtom(selectedTaskIdsAtom);
  const [isAskingDelete, setIsAskingDelete] = useAtom(askDeleteSelectedAtom);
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
      <Popover>
        <PopoverTrigger asChild>
          <Action disabled={isAllDone} label="Schedule">
            <CalendarClock />
          </Action>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto gap-0 p-0">
          <div className="flex flex-col border-b p-1">
            {scheduleDays(today).map(({ date, label }) => (
              <Button
                className="justify-between font-normal"
                key={label}
                onClick={() => schedule(date)}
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
            onSelect={(date) => schedule(pickerDateToTemporal(date))}
            required
            selected={undefined}
          />
        </PopoverContent>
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
            onSelect={afterClose(() => setIsAskingDelete(true))}
            variant="destructive"
          >
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog onOpenChange={setIsAskingDelete} open={isAskingDelete}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusList();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {tasks.length} {tasks.length === 1 ? "task" : "tasks"}?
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
