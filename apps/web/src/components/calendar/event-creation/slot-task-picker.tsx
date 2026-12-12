import type {
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { slotTasks } from "@kompose/state/slot-tasks";
import { searchTasks } from "@kompose/state/task-search";
import { formatDuration } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { TagGlyph } from "@/components/tags/tag-glyph";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { formatPlainDate } from "@/lib/temporal-utils";
import type { TaskDropUpdate } from "../dnd/drop-handlers";
import { buildTaskMoveUpdate } from "../dnd/drop-handlers";

function focusSearch(input: HTMLInputElement | null) {
  // Radix selects on mouse down, before the browser focuses the tab.
  if (input) {
    requestAnimationFrame(() => input.focus({ preventScroll: true }));
  }
}

export function SlotTaskPicker({
  start,
  onPick,
}: {
  start: Temporal.ZonedDateTime;
  onPick: () => void;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const { tasksQuery, updateTask } = useTasks();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<TaskDropUpdate | null>(null);
  const [scope, setScope] = useState<UpdateScope>("this");
  const { due, inbox, later } = slotTasks(tasksQuery.data ?? [], today);
  function choose(task: TaskSelectDecoded) {
    const update = buildTaskMoveUpdate(task, start);
    if (!update) {
      return;
    }
    if (task.seriesMasterId) {
      setScope("this");
      setPending(update);
      return;
    }
    updateTask.mutate(update);
    onPick();
  }
  function group(tasks: TaskSelectDecoded[], heading?: string) {
    if (!tasks.length) {
      return null;
    }
    return (
      <CommandGroup heading={heading}>
        {tasks.map((task) => (
          <CommandItem
            key={task.id}
            onSelect={() => choose(task)}
            value={task.id}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm">{task.title}</span>
              <span className="text-muted-foreground flex flex-wrap items-center gap-x-3">
                {formatDuration(task.durationMinutes)}
                {task.startDate && (
                  <span>
                    {formatPlainDate(task.startDate, {
                      day: "numeric",
                      month: "short",
                    })}
                  </span>
                )}
                {task.dueDate && (
                  <span>
                    Due{" "}
                    {formatPlainDate(task.dueDate, {
                      day: "numeric",
                      month: "short",
                    })}
                  </span>
                )}
                {task.tags.map((tag) => (
                  <span
                    className="flex min-w-0 items-center gap-1"
                    key={tag.id}
                  >
                    <TagGlyph className="size-3" tag={tag} />
                    <span className="truncate">{tag.name}</span>
                  </span>
                ))}
              </span>
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    );
  }
  return (
    <>
      <Command
        onKeyDownCapture={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        shouldFilter={false}
      >
        <CommandInput
          aria-label="Search tasks"
          onValueChange={setQuery}
          placeholder="Search tasks…"
          ref={focusSearch}
          value={query}
        />
        <CommandList>
          <CommandEmpty>
            {tasksQuery.isPending ? "Loading tasks…" : "No tasks found."}
          </CommandEmpty>
          {query.trim() ? (
            group(searchTasks([...due, ...inbox, ...later], query).todo)
          ) : (
            <>
              {group(due, "Overdue and today")}
              {group(inbox, "Inbox")}
              {group(later, "Later")}
            </>
          )}
        </CommandList>
      </Command>
      {pending && (
        <RecurrenceScopeDialog
          description={SCOPE_DIALOG_COPY.saveTask.description}
          onConfirm={() => {
            updateTask.mutate({ ...pending, scope });
            onPick();
          }}
          onOpenChange={(open) => {
            if (!open) {
              setPending(null);
            }
          }}
          onValueChange={setScope}
          open
          options={TASK_UPDATE_SCOPE_OPTIONS}
          title={SCOPE_DIALOG_COPY.saveTask.title}
          value={scope}
        />
      )}
    </>
  );
}
