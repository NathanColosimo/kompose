"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskSearchDestination } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { checklistProgress } from "@kompose/state/checklist";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { fold, matchParts } from "@kompose/state/match-parts";
import {
  matchedNotes,
  oncePerSeries,
  searchTasks,
} from "@kompose/state/task-search";
import type { CommandBarItemOpenRequest } from "@kompose/state/task-search-routing";
import {
  createCommandBarItemOpenRequest,
  serializeCommandBarItemOpenRequest,
} from "@kompose/state/task-search-routing";
import { useAtomValue, useStore } from "jotai";
import {
  CalendarClockIcon,
  CalendarIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  InboxIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { formatPlainDate } from "@/lib/temporal-utils";
import { applyCommandBarItemOpenRequestAtom } from "@/state/command-bar";

interface CommandBarSearchTasksProps {
  search: string;
  selectionMode?: "desktop-popup" | "local";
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
    const label = destination.date
      ? formatSidebarDateLabel(destination.date, today)
      : "Today";

    return (
      <span className="text-muted-foreground flex items-center gap-1 text-sm">
        <CalendarClockIcon className="size-3.5" />
        {label}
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
  onSelect,
  task,
  today,
}: {
  destination: TaskSearchDestination;
  search: string;
  onSelect: (
    taskId: string,
    destination: TaskSearchDestination
  ) => Promise<void>;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const wanted = fold(search.trim());
  const tag =
    wanted && task.tags.find((each) => fold(each.name).includes(wanted));
  const notes =
    wanted &&
    !fold(task.title).includes(wanted) &&
    matchedNotes(task.description, search);
  const progress = checklistProgress(task.description);
  const StatusIcon = getStatusIcon(task.status);
  const handleSelect = useCallback(() => {
    onSelect(task.id, destination).catch((error) => {
      console.warn("Failed to open task from command bar.", error);
    });
  }, [onSelect, task.id, destination]);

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

export function selectLocalTask(
  store: ReturnType<typeof useStore>,
  request: CommandBarItemOpenRequest,
  pathname: string,
  push: (path: "/dashboard") => void
) {
  // Only the calendar needs its page mounted. Sidebar rows live in the layout.
  if (request.target === "calendar" && pathname !== "/dashboard") {
    push("/dashboard");
  }
  store.set(applyCommandBarItemOpenRequestAtom, request);
}

/** From the desktop popup, which starts afresh the next time it's opened. */
export async function selectInMainWindow(
  store: ReturnType<typeof useStore>,
  request: CommandBarItemOpenRequest
) {
  await desktopBridge().openTask(serializeCommandBarItemOpenRequest(request));
  store.set(commandBarOpenAtom, false);
}

/**
 * The tasks `search` finds, and `row`, which draws one that opens when picked.
 * See documents/command-bar.md for search destinations and desktop task opening.
 */
export function useTaskSearch({
  search,
  selectionMode = "local",
}: CommandBarSearchTasksProps) {
  const { data: tasks, isLoading } = useTasksQuery();
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);

  const store = useStore();
  const pathname = usePathname();
  const { push } = useRouter();

  const { todo, done } = useMemo(() => {
    const searchable = oncePerSeries(tasks ?? [], today);
    return search.trim()
      ? searchTasks(searchable, search)
      : { todo: searchable.filter((task) => task.status !== "done"), done: [] };
  }, [tasks, search, today]);

  const handleSelectTask = useCallback(
    async (taskId: string, destination: TaskSearchDestination) => {
      if (destination.kind === "unmapped") {
        return;
      }
      const request = createCommandBarItemOpenRequest({
        destination,
        itemKey: taskId,
      });

      if (selectionMode === "desktop-popup" && isDesktopRuntime()) {
        await selectInMainWindow(store, request);
        return;
      }

      selectLocalTask(store, request, pathname, push);
    },
    [selectionMode, store, pathname, push]
  );

  const row = (task: Task) => (
    <TaskSearchResult
      destination={
        deriveTaskPresentation(task, { now, timeZone, today }).destination
      }
      key={task.id}
      onSelect={handleSelectTask}
      search={search}
      task={task}
      today={today}
    />
  );
  return { done, isLoading, row, tasks, todo };
}

export function CommandBarSearchTasks(props: CommandBarSearchTasksProps) {
  const { done, isLoading, row, todo } = useTaskSearch(props);

  if (isLoading) {
    return <CommandEmpty>Loading tasks…</CommandEmpty>;
  }

  if (todo.length === 0 && done.length === 0) {
    return (
      <CommandEmpty>
        {props.search ? "No tasks found." : "No tasks yet."}
      </CommandEmpty>
    );
  }

  return (
    <>
      {todo.length > 0 && (
        <CommandGroup heading="Tasks">{todo.map(row)}</CommandGroup>
      )}
      {done.length > 0 && (
        <CommandGroup heading="Done">{done.map(row)}</CommandGroup>
      )}
    </>
  );
}
