"use client";

import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { oneLine } from "@kompose/state/checklist";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { subtasksOf } from "@kompose/state/subtasks";
import { formatScheduledAt } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

const SHORT_DATE = { day: "numeric", month: "short" } as const;

/** "Today 9:00 AM", "Dec 12" or "Due Dec 14": when a subtask is planned. */
function useWhen(task: TaskSelectDecoded): string | null {
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  if (task.startDate && task.startTime) {
    return formatScheduledAt(
      task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone }),
      today
    );
  }
  if (task.startDate) {
    return formatPlainDate(task.startDate, SHORT_DATE);
  }
  if (task.dueDate) {
    return `Due ${formatPlainDate(task.dueDate, SHORT_DATE)}`;
  }
  return null;
}

/**
 * A task's subtasks in its editor: tick one, open it in the editor, or type
 * a title to add one. Each is an ordinary task, saved at once.
 */
export function TaskSubtasks({
  onOpen,
  parent,
}: {
  onOpen: (taskId: string) => void;
  parent: TaskSelectDecoded;
}) {
  const { createTask, tasksQuery, updateTask } = useTasks();
  const [adding, setAdding] = useState("");
  const headingId = useId();
  const subtasks = subtasksOf(tasksQuery.data ?? [], parent.id);
  const done = subtasks.filter((task) => task.status === "done").length;

  function add() {
    const title = adding.trim();
    setAdding("");
    if (title) {
      createTask.mutate({ parentTaskId: parent.id, title });
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <h3
        className="text-muted-foreground mb-1 flex gap-1.5 text-xs font-medium"
        id={headingId}
      >
        Subtasks
        {subtasks.length > 0 ? (
          <span className="tabular-nums">
            {done}/{subtasks.length}
          </span>
        ) : null}
      </h3>
      <ul>
        {subtasks.map((subtask) => (
          <SubtaskRow
            key={subtask.id}
            onDone={(isDone) =>
              updateTask.mutate({
                id: subtask.id,
                scope: "this",
                task: { status: isDone ? "done" : "todo" },
              })
            }
            onOpen={() => onOpen(subtask.id)}
            task={subtask}
          />
        ))}
      </ul>
      <div className="flex items-center gap-2 px-1">
        <Plus
          aria-hidden
          className="text-muted-foreground size-4 shrink-0"
          strokeWidth={1.75}
        />
        <input
          aria-label="Add subtask"
          className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent py-1 text-sm outline-none"
          onBlur={add}
          onChange={(event) => setAdding(oneLine(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) {
              return;
            }
            // Enter adds it and leaves the field ready for the next.
            event.preventDefault();
            add();
          }}
          placeholder="Add subtask"
          value={adding}
        />
      </div>
    </section>
  );
}

function SubtaskRow({
  onDone,
  onOpen,
  task,
}: {
  onDone: (done: boolean) => void;
  onOpen: () => void;
  task: TaskSelectDecoded;
}) {
  const when = useWhen(task);
  const isDone = task.status === "done";
  return (
    <li className="hover:bg-muted/50 focus-within:bg-muted/50 flex items-center gap-2 rounded-md px-1">
      <Checkbox
        aria-label={`Done: ${task.title}`}
        checked={isDone}
        className="rounded-full"
        onCheckedChange={(checked) => onDone(checked === true)}
      />
      <button
        aria-label={`Open ${task.title || "(No title)"}`}
        className="focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-left text-sm outline-none focus-visible:ring-2"
        onClick={onOpen}
        type="button"
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            isDone && "text-muted-foreground line-through"
          )}
        >
          {task.title || "(No title)"}
        </span>
        {when ? (
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {when}
          </span>
        ) : null}
        <ChevronRight
          aria-hidden
          className="text-muted-foreground size-3.5 shrink-0"
        />
      </button>
    </li>
  );
}

/** "‹ In English project 4": back to a subtask's parent. */
export function SubtaskParentLink({
  onOpen,
  parent,
}: {
  onOpen: (taskId: string) => void;
  parent: TaskSelectDecoded;
}) {
  return (
    <button
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 -mt-1 flex max-w-full items-center gap-1 rounded-sm text-xs outline-none focus-visible:ring-2"
      onClick={() => onOpen(parent.id)}
      type="button"
    >
      <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">In {parent.title || "(No title)"}</span>
    </button>
  );
}
