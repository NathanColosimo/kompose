"use client";

import { useDndContext } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import type { StateConfig } from "@kompose/state/config";
import { useStateConfig } from "@kompose/state/config";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { useAtom, useSetAtom } from "jotai";
import { Check, Ellipsis, ListChecks, Trash2, Undo2, X } from "lucide-react";
import type { ComponentProps } from "react";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { uuidv7 } from "uuidv7";
import { hotkeyOptions } from "@/components/hotkeys/calendar-hotkeys";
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
import { useContextMenuActions } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { focusTaskList, listedTaskIds } from "@/hooks/use-list-keys";
import { dropRowsAtom, keepRowsAtom } from "@/hooks/use-toggle-done";
import { cn } from "@/lib/utils";
import { selectedTaskIdsAtom } from "@/state/task-selection";

/** More names than this are a count: "12 of 60 tasks". */
const MAX_NAMED = 3;

function Action({
  className,
  label,
  ...props
}: { label: string } & ComponentProps<"button">) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          // In a narrow list with large text these give way before the count.
          className={cn(
            "text-muted-foreground size-8 min-w-5 shrink-[9999] pointer-coarse:size-11",
            className
          )}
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
 * failed, and offers to send only those again.
 */
async function saveAll(
  notifyError: StateConfig["notifyError"],
  verb: string,
  sent: Task[],
  save: (task: Task) => Promise<unknown>
) {
  const results = await Promise.allSettled(sent.map(save));
  const failed = sent.filter((_, at) => results[at]?.status === "rejected");
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    const names = failed.map(({ title }) => `“${title || "(No title)"}”`);
    notifyError?.(failure.reason, {
      title: `Couldn't ${verb} ${
        failed.length > MAX_NAMED
          ? `${failed.length} of ${sent.length} tasks`
          : names.join(", ")
      }`,
      tryAgain: () => saveAll(notifyError, verb, failed, save),
    });
  }
}

/** In the list's heading while tasks are selected, for all of them at once. */
export function SelectedTaskActions() {
  const { notifyError } = useStateConfig();
  const { deleteTask, updateTask } = useTaskMutations();
  const { data: allTasks = [] } = useTasksQuery();
  const [selectedIds, setSelected] = useAtom(selectedTaskIdsAtom);
  const dropRows = useSetAtom(dropRowsAtom);
  const keepRows = useSetAtom(keepRowsAtom);
  const [isAskingDelete, setIsAskingDelete] = useState(false);
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();

  const tasks = allTasks.filter(({ id }) => selectedIds.has(id));
  const todo = tasks.filter(({ status }) => status !== "done");
  const isAllDone = todo.length === 0;
  const repeating = tasks.filter(({ seriesMasterId }) => seriesMasterId);

  const selectAll = () => setSelected(listedTaskIds());
  const focusList = () => focusTaskList({ preventScroll: true });
  const end = () => {
    setSelected([]);
    focusList();
  };
  // While a task is dragged, Escape only puts it back.
  const { active } = useDndContext();
  useHotkeys("escape", end, { ...hotkeyOptions, enabled: !active });
  useHotkeys("mod+a", selectAll, { ...hotkeyOptions, preventDefault: true });

  function toggleDone() {
    end();
    const together = uuidv7();
    const changing = isAllDone ? tasks : todo;
    for (const { id } of changing) {
      keepRows(id);
    }
    saveAll(
      notifyError,
      isAllDone ? "change" : "complete",
      changing,
      ({ id }) =>
        updateTask.mutateAsync({
          failureMessage: null,
          id,
          offersUndo: together,
          scope: "this",
          task: { status: isAllDone ? "todo" : "done" },
        })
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

  return (
    <>
      {/* Not last: "+" takes that place at once, and a double click would press
          it. For a finger it goes before the count, away from Done. */}
      <Action
        className="pointer-coarse:order-first"
        label="Clear selection"
        onClick={end}
      >
        <X />
      </Action>
      <Action
        label={isAllDone ? "Mark as not done" : "Mark as done"}
        onClick={toggleDone}
      >
        {isAllDone ? <Undo2 /> : <Check />}
      </Action>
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
              {allTasks.some(
                ({ id, parentTaskId }) =>
                  parentTaskId &&
                  selectedIds.has(parentTaskId) &&
                  !selectedIds.has(id)
              )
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
