import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskSearchDestination } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { taskSteps } from "@kompose/state/checklist";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { lineWith, matchParts } from "@kompose/state/match-parts";
import { matchedNotes, searchTasks } from "@kompose/state/task-search";
import { useAtomValue } from "jotai";
import {
  CalendarClockIcon,
  CalendarIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  InboxIcon,
} from "lucide-react";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { formatPlainDate } from "@/lib/temporal-utils";
import type { CommandBarPick } from "@/state/command-bar";

interface CommandBarSearchTasksProps {
  onPick: (pick: CommandBarPick) => void;
  search: string;
}

function getStatusIcon(status: "todo" | "in_progress" | "done") {
  switch (status) {
    case "done":
      return CircleCheckIcon;
    case "in_progress":
      return CircleDotIcon;
    default:
      return CircleIcon;
  }
}

function TaskLocationIndicator({
  destination,
  today,
}: {
  destination: TaskSearchDestination;
  today: Temporal.PlainDate;
}) {
  if (destination.kind === "calendar") {
    return (
      <span className="text-muted-foreground flex items-center gap-1 text-sm">
        <CalendarIcon className="size-3.5" />
        {formatPlainDate(destination.date, {
          day: "numeric",
          month: "short",
        })}
      </span>
    );
  }

  if (destination.kind === "sidebar" && destination.view === "today") {
    return (
      <span className="text-muted-foreground flex items-center gap-1 text-sm">
        <CalendarClockIcon className="size-3.5" />
        {formatSidebarDateLabel(destination.date, today)}
      </span>
    );
  }

  return (
    <span className="text-muted-foreground flex items-center gap-1 text-sm">
      <InboxIcon className="size-3.5" />
      {destination.kind === "sidebar" && destination.view === "inbox"
        ? "Inbox"
        : "Task"}
    </span>
  );
}

function highlight(text: string, search: string) {
  let offset = 0;
  return matchParts(text, search).map((part) => {
    offset += part.text.length;
    return part.isMatch ? (
      <mark
        className="bg-primary/15 text-foreground rounded-sm font-medium"
        key={offset}
      >
        {part.text}
      </mark>
    ) : (
      part.text
    );
  });
}

function TaskSearchResult({
  search,
  destination,
  onPick,
  task,
  today,
}: {
  destination: TaskSearchDestination;
  search: string;
  onPick: (pick: CommandBarPick) => void;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const tag = task.tags.find((each) => lineWith(each.name, search));
  const notes = matchedNotes(task, search);
  const subtaskFacts = useAtomValue(subtaskFactsAtomFamily(task.id));
  const progress = taskSteps(task, subtaskFacts);
  const StatusIcon = getStatusIcon(task.status);
  const handleSelect = () => {
    if (destination.kind === "unmapped") {
      return;
    }
    onPick({
      date: destination.date?.toString(),
      requestId: crypto.randomUUID(),
      sidebarView:
        destination.kind === "sidebar" ? destination.view : undefined,
      target: destination.kind,
      taskId: task.id,
    });
  };

  return (
    <CommandItem onSelect={handleSelect} value={`task:${task.id}`}>
      <StatusIcon className="text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{highlight(task.title, search)}</span>
        {notes && (
          <span className="text-muted-foreground block truncate text-xs">
            {highlight(notes, search)}
          </span>
        )}
      </span>
      {tag && (
        <span className="max-w-24 truncate text-xs">
          {highlight(tag.name, search)}
        </span>
      )}
      {progress && (
        <span className="text-muted-foreground text-xs tabular-nums">
          {progress.done}/{progress.total}
        </span>
      )}
      <TaskLocationIndicator destination={destination} today={today} />
    </CommandItem>
  );
}

function formatSidebarDateLabel(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
) {
  const dayOffset = today.until(date, { largestUnit: "day" }).days;

  if (dayOffset === 0) {
    return "Today";
  }
  if (dayOffset === 1) {
    return "Tomorrow";
  }
  if (dayOffset === -1) {
    return "Yesterday";
  }

  return formatPlainDate(date, {
    day: "numeric",
    month: "short",
  });
}

/** See documents/command-bar.md for search destinations and desktop task opening. */
export function CommandBarSearchTasks({
  onPick,
  search,
}: CommandBarSearchTasksProps) {
  const { data: tasks, isLoading } = useTasksQuery({
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);

  const { todo, done } = useMemo(() => {
    const searchable = (tasks ?? []).filter(
      (task) => task.seriesMasterId === null
    );
    return search.trim()
      ? searchTasks(searchable, search)
      : { todo: searchable.filter((task) => task.status !== "done"), done: [] };
  }, [tasks, search]);

  if (isLoading) {
    return <CommandEmpty>Loading tasks…</CommandEmpty>;
  }

  if (todo.length === 0 && done.length === 0) {
    return (
      <CommandEmpty>
        {search ? "No tasks found." : "No tasks yet."}
      </CommandEmpty>
    );
  }

  function group(heading: string, matches: Task[]) {
    if (!matches.length) {
      return null;
    }
    return (
      <CommandGroup heading={heading}>
        {matches.map((task) => (
          <TaskSearchResult
            destination={
              deriveTaskPresentation(task, { now, timeZone, today }).destination
            }
            key={task.id}
            onPick={onPick}
            search={search}
            task={task}
            today={today}
          />
        ))}
      </CommandGroup>
    );
  }
  return (
    <>
      {group("Tasks", todo)}
      {group("Done", done)}
    </>
  );
}
