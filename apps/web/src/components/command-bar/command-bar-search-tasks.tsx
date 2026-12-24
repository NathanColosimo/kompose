"use client";

import { missingWords } from "@kompose/api/lib/text-search";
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
import { lineWith, matchParts } from "@kompose/state/match-parts";
import {
  matchedNotes,
  oncePerSeries,
  searchTasks,
} from "@kompose/state/task-search";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import {
  createCommandBarTaskOpenRequest,
  serializeCommandBarTaskOpenRequest,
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
import { applyCommandBarTaskOpenRequestAtom } from "@/state/command-bar";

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
  const missing = missingWords([task.title], search);
  const tag = task.tags.find((each) => lineWith(each.name, missing || search));
  const notes = matchedNotes(task, search);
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
      {/* With large text on a phone what's beside the title goes under it, or
          the title would have room for a letter or two. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <span className="min-w-0 flex-1 basis-30">
          <span className="line-clamp-2 wrap-anywhere">
            {highlight(task.title, search)}
          </span>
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
      </span>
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
  request: CommandBarTaskOpenRequest,
  pathname: string,
  push: (path: "/dashboard") => void
) {
  // Only the calendar needs its page mounted. Sidebar rows live in the layout.
  if (request.target === "calendar" && pathname !== "/dashboard") {
    push("/dashboard");
  }
  store.set(applyCommandBarTaskOpenRequestAtom, request);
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
      const request = createCommandBarTaskOpenRequest({ taskId, destination });

      if (selectionMode === "desktop-popup" && isDesktopRuntime()) {
        await desktopBridge().openTask(
          serializeCommandBarTaskOpenRequest(request)
        );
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

/** Every row is drawn again on each key. With 290, some took 160 ms. */
const MAX_ROWS = 50;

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

  const todoRows = todo.slice(0, MAX_ROWS);
  const doneRows = done.slice(0, MAX_ROWS - todoRows.length);
  const more = todo.length + done.length - todoRows.length - doneRows.length;
  return (
    // At the last row, the list scrolls on to the line under it.
    <div className="[&_[cmdk-group]:has(+p)_[cmdk-item]:last-child]:scroll-mb-7">
      {todoRows.length > 0 && (
        <CommandGroup heading="Tasks">{todoRows.map(row)}</CommandGroup>
      )}
      {doneRows.length > 0 && (
        <CommandGroup heading="Done">{doneRows.map(row)}</CommandGroup>
      )}
      {more > 0 && (
        <p className="text-muted-foreground px-5.5 pb-3 text-xs tabular-nums">
          {more} more. Type to narrow the list.
        </p>
      )}
    </div>
  );
}
