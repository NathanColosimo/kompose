import { fold, missingWords } from "@kompose/api/lib/text-search";
import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskSearchDestination } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import {
  monthWindows,
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  googleCalendarsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { googleEventsByDay } from "@kompose/state/day-items";
import type { SearchRow } from "@kompose/state/event-search";
import { COMING_DAYS, comingRows, foundBy } from "@kompose/state/event-search";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { lineWith } from "@kompose/state/match-parts";
import { matchedNotes, searchTasks } from "@kompose/state/task-search";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CircleCheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import type { EventListItem } from "@/components/calendar/event-list-row";
import { editorTimes } from "@/components/calendar/event-list-row";
import { eventColor } from "@/components/calendar/events/block-content";
import { useEventBackground } from "@/components/calendar/events/use-event-background";
import { MatchText } from "@/components/match-text";
import { CommandItem, CommandShortcut } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import type { CommandBarPick } from "@/state/command-bar";

interface FoundTask {
  destination: Exclude<TaskSearchDestination, { kind: "unmapped" }>;
  key: string;
  task: Task;
}
type FoundEvent = EventListItem & { key: string };
export type Found = FoundTask | FoundEvent;

/** How many go above the "New" rows, where Enter opens the first one. */
const FIRST_SHOWN = 4;

const NOT_IN_A_WORD = /[^\p{L}\p{N}]+/gu;

/** Whether each word of `text` starts one of the title's: "tea" isn't in "Steam". */
function startsWords(title: string | undefined, text: string) {
  const folded = fold(title ?? "");
  const words = ` ${folded} ${folded.replace(NOT_IN_A_WORD, " ")}`;
  return fold(text)
    .split(" ")
    .every((word) => words.includes(` ${word}`));
}

/**
 * A repeating task only on its next day, or its days would fill the list. One
 * of them without a date is listed as any other task.
 */
function withoutLaterRepeats(tasks: Task[], today: Temporal.PlainDate) {
  const dayOf = (task?: Task) => task?.startDate?.toString() ?? "";
  const next = new Map<string, Task>();
  for (const task of tasks) {
    const other = next.get(task.seriesMasterId ?? "");
    if (
      task.seriesMasterId &&
      task.status !== "done" &&
      dayOf(task) >= today.toString() &&
      (!other || dayOf(task) < dayOf(other))
    ) {
      next.set(task.seriesMasterId, task);
    }
  }
  return tasks.filter(
    (task) =>
      !(task.seriesMasterId && task.startDate) ||
      next.get(task.seriesMasterId) === task
  );
}

/** The next two weeks' events, whose months the calendar has loaded too. */
function useComingEvents(today: Temporal.PlainDate) {
  const timeZone = useAtomValue(timezoneAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const windows = useMemo(
    () => monthWindows(today, today.add({ days: COMING_DAYS - 1 }), timeZone),
    [timeZone, today]
  );
  const { events } = useGoogleEvents({ visibleCalendars, windows });
  return useMemo(() => {
    const { allDay, timed } = googleEventsByDay(events, calendars, timeZone);
    return comingRows({ allDay, now, timed, today });
  }, [calendars, events, now, timeZone, today]);
}

/**
 * What `text` finds, or with none, the open tasks and the coming events. Only
 * what is loaded already goes in `first`, so an answer from the server never
 * changes what Enter does. With no text it has the tasks added since the bar
 * opened.
 */
export function useFound(text: string, openedAt: Temporal.Instant) {
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { data: tasks, isPending } = useTasksQuery({
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const coming = useComingEvents(today);
  const { error, isSearching, rows } = useEventSearch(text, today);

  const { done, todo } = useMemo(() => {
    const searchable = withoutLaterRepeats(tasks ?? [], today);
    const found = text
      ? searchTasks(searchable, text)
      : {
          done: [],
          todo: searchable.filter((task) => task.status !== "done"),
        };
    const placed = (each: Task[]) =>
      each.flatMap((task): FoundTask[] => {
        const { destination } = deriveTaskPresentation(task, {
          now,
          timeZone,
          today,
        });
        return destination.kind === "unmapped"
          ? []
          : [{ destination, key: `task:${task.id}`, task }];
      });
    return { done: placed(found.done), todo: placed(found.todo) };
  }, [now, tasks, text, timeZone, today]);

  const { earlier, later, soon } = useMemo(() => {
    const seen = new Set<string>();
    // A repeating event is listed once. `coming` isn't narrowed to `text` yet.
    const once = (each: SearchRow[]) =>
      each.filter((row): row is FoundEvent => {
        if (row.type === "day" || row.type === "earlier") {
          return false;
        }
        const { description, id, location, recurringEventId, summary } =
          row.item.source.event;
        const series = recurringEventId ?? id;
        const isNew = !(
          seen.has(series) ||
          missingWords([summary, location, description], text)
        );
        if (isNew) {
          seen.add(series);
        }
        return isNew;
      });
    const past = rows.findIndex((row) => row.type === "earlier");
    const split = past === -1 ? rows.length : past;
    return {
      soon: once(coming),
      later: once(rows.slice(0, split)),
      earlier: once(rows.slice(split)),
    };
  }, [coming, rows, text]);

  let first: Found[] = todo.filter(
    ({ task }) => task.createdAt.epochMilliseconds > openedAt.epochMilliseconds
  );
  if (text) {
    const firstEvents = soon.filter(({ item }) =>
      startsWords(item.source.event.summary, text)
    );
    const firstTasks = todo
      .filter(({ task }) => startsWords(task.title, text))
      .slice(0, FIRST_SHOWN - Math.min(firstEvents.length, FIRST_SHOWN / 2));
    first = [...firstTasks, ...firstEvents].slice(0, FIRST_SHOWN);
  }
  return {
    done,
    earlier,
    error,
    events: [...soon, ...later].filter((row) => !first.includes(row)),
    first,
    isLoading: isPending || isSearching,
    tasks: todo.filter((row) => !first.includes(row)),
  };
}

interface FoundRowProps<T> {
  found: T;
  onPick: (pick: CommandBarPick) => void;
  search: string;
}

export function FoundRow({ found, ...props }: FoundRowProps<Found>) {
  return "task" in found ? (
    <TaskRow found={found} {...props} />
  ) : (
    <EventRow found={found} {...props} />
  );
}

const STATUS_ICONS = {
  done: CircleCheckIcon,
  in_progress: CircleDotIcon,
  todo: CircleIcon,
};

function TaskRow({
  found: { destination, key, task },
  onPick,
  search,
}: FoundRowProps<FoundTask>) {
  const today = useAtomValue(todayPlainDateAtom);
  const StatusIcon = STATUS_ICONS[task.status];
  return (
    <Row
      detail={
        matchedNotes(task, search) ??
        task.tags.find((tag) => lineWith(tag.name, search))?.name
      }
      mark={<StatusIcon className="text-muted-foreground" />}
      onSelect={() => {
        // Its ID changes once it's saved, so nothing would open by this one.
        if (task.userId === "optimistic") {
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
      }}
      search={search}
      title={task.title}
      value={key}
      when={
        destination.date
          ? whenLabel(
              destination.date,
              today,
              destination.kind === "calendar" ? task.startTime : null
            )
          : "Inbox"
      }
    />
  );
}

function EventRow({
  found: { key, ...row },
  onPick,
  search,
}: FoundRowProps<FoundEvent>) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { accessRole, accountId, calendarId, event } = row.item.source;
  const { notes, place } = foundBy(event, search);
  return (
    <Row
      detail={place ?? notes}
      isStruck={eventReply(event) === "declined"}
      mark={
        <span className="flex w-4 shrink-0 justify-center self-stretch py-0.5">
          <span
            className="w-1 rounded-full bg-(--event)"
            style={eventColor(useEventBackground(row.item.source))}
          />
        </span>
      }
      onSelect={() => {
        onPick({
          event: {
            accountId,
            calendarId,
            event,
            readOnlyReason: calendarEventEditBlockReason(event, accessRole),
            ...editorTimes(row, timeZone),
          },
        });
      }}
      search={search}
      title={eventTitle(event)}
      value={key}
      when={
        row.type === "event"
          ? whenLabel(
              row.item.start.toPlainDate(),
              today,
              row.item.start.toPlainTime()
            )
          : whenLabel(row.item.date, today)
      }
    />
  );
}

function whenLabel(
  day: Temporal.PlainDate,
  today: Temporal.PlainDate,
  time?: Temporal.PlainTime | null
) {
  const label = formatDayLabel(day, today);
  return time
    ? `${label} ${time.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" })}`
    : label;
}

function Row({
  detail,
  isStruck,
  mark,
  onSelect,
  search,
  title,
  value,
  when,
}: {
  /** What it was found by, if that isn't its title. */
  detail?: string | null;
  isStruck?: boolean;
  mark: ReactNode;
  onSelect: () => void;
  search: string;
  title: string;
  value: string;
  when: string;
}) {
  return (
    <CommandItem onSelect={onSelect} value={value}>
      {mark}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "line-clamp-2 wrap-anywhere",
            isStruck && "text-muted-foreground line-through"
          )}
        >
          <MatchText search={search} text={title} />
        </span>
        {detail ? (
          <span className="text-muted-foreground block truncate text-xs">
            <MatchText search={search} text={detail} />
          </span>
        ) : null}
      </span>
      <CommandShortcut className="shrink-0 tracking-normal tabular-nums">
        {when}
      </CommandShortcut>
    </CommandItem>
  );
}
