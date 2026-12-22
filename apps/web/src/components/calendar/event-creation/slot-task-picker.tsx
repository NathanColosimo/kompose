"use client";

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
import { taskEditPatch } from "@kompose/state/task-recurrence";
import { searchTasks } from "@kompose/state/task-search";
import { formatDuration } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CalendarDays, Clock, Repeat } from "lucide-react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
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
import { cn } from "@/lib/utils";

function TaskChoice({
  onPick,
  task,
  today,
}: {
  onPick: (task: TaskSelectDecoded) => void;
  task: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  const isPastDue =
    task.dueDate !== null &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;
  return (
    <CommandItem onSelect={() => onPick(task)} value={task.id}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">{task.title}</span>
        <span className="text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
          <span className="flex items-center gap-1">
            <Clock className="size-3" />
            {formatDuration(task.durationMinutes)}
          </span>
          {/* A repeating task's occurrences share a title and length. */}
          {task.seriesId && task.startDate ? (
            <span className="flex items-center gap-1">
              <Repeat className="size-3" />
              {formatPlainDate(task.startDate, {
                day: "numeric",
                month: "short",
                weekday: "short",
              })}
            </span>
          ) : null}
          {task.dueDate ? (
            <span
              className={cn(
                "flex items-center gap-1",
                isPastDue && "text-destructive"
              )}
            >
              <CalendarDays className="size-3" />
              Due{" "}
              {formatPlainDate(task.dueDate, {
                day: "numeric",
                month: "short",
              })}
            </span>
          ) : null}
          {task.tags.map((tag) => (
            <span className="flex min-w-0 items-center gap-1" key={tag.id}>
              <TagGlyph className="size-3 shrink-0" tag={tag} />
              <span className="truncate">{tag.name}</span>
            </span>
          ))}
        </span>
      </span>
    </CommandItem>
  );
}

/**
 * The create popover's third choice: a task still to do with no time,
 * scheduled at the slot with its own length. Its due date stays as it is.
 */
export function SlotTaskPicker({
  onPicked,
  start,
}: {
  onPicked: () => void;
  start: Temporal.ZonedDateTime;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const { tasksQuery, updateTask } = useTasks();
  const [text, setText] = useState("");
  const [repeating, setRepeating] = useState<TaskSelectDecoded | null>(null);
  const [scope, setScope] = useState<UpdateScope>("this");
  const query = text.trim();
  const offered = slotTasks(tasksQuery.data ?? [], today);

  const place = (task: TaskSelectDecoded, placeScope: UpdateScope) => {
    updateTask.mutate({
      id: task.id,
      scope: placeScope,
      task: taskEditPatch(task, {
        startDate: start.toPlainDate(),
        startTime: start.toPlainTime(),
      }),
    });
    onPicked();
  };
  // A repeating task asks for its scope first, as its drag onto the
  // calendar does.
  const pick = (task: TaskSelectDecoded) => {
    if (!task.seriesId) {
      place(task, "this");
      return;
    }
    setScope("this");
    setRepeating(task);
  };

  const choices = (heading: string | undefined, tasks: TaskSelectDecoded[]) =>
    tasks.length > 0 ? (
      <CommandGroup heading={heading}>
        {tasks.map((task) => (
          <TaskChoice key={task.id} onPick={pick} task={task} today={today} />
        ))}
      </CommandGroup>
    ) : null;

  let empty = "Every task still to do has a time.";
  if (query) {
    empty = `No unscheduled tasks match “${query}”`;
  } else if (tasksQuery.data === undefined) {
    empty = "Loading tasks…";
  }

  return (
    <>
      <Command className="bg-transparent p-0" shouldFilter={false}>
        <CommandInput
          aria-label="Search tasks"
          autoFocus
          onValueChange={setText}
          placeholder="Search tasks"
          value={text}
        />
        <CommandList className="mt-1">
          <CommandEmpty>{empty}</CommandEmpty>
          {query ? (
            choices(
              undefined,
              searchTasks(
                [...offered.due, ...offered.inbox, ...offered.later],
                query
              ).todo
            )
          ) : (
            <>
              {choices("Overdue and today", offered.due)}
              {choices("Inbox", offered.inbox)}
              {choices("Later", offered.later)}
            </>
          )}
        </CommandList>
      </Command>
      <RecurrenceScopeDialog
        confirmLabel="Apply"
        description={SCOPE_DIALOG_COPY.saveTask.description}
        onConfirm={() => {
          if (repeating) {
            place(repeating, scope);
          }
        }}
        onOpenChange={(open) => {
          if (!open) {
            setRepeating(null);
          }
        }}
        onValueChange={setScope}
        open={repeating !== null}
        options={TASK_UPDATE_SCOPE_OPTIONS}
        title={SCOPE_DIALOG_COPY.saveTask.title}
        value={scope}
      />
    </>
  );
}
