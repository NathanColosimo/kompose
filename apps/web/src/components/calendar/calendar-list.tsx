import { pluginName } from "@kompose/plugins";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  DAY_DATA_QUERY_KEY,
  hasDayDataAtom,
} from "@kompose/state/atoms/day-data";
import {
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useStateConfig } from "@kompose/state/config";
import type { DayItem } from "@kompose/state/day-items";
import {
  googleEventsByDay,
  tasksByDay,
  workoutSegmentsByDay,
} from "@kompose/state/day-items";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useQueries } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useId } from "react";
import type { Temporal } from "temporal-polyfill";
import { TaskEditPopover } from "@/components/task-form/task-edit-popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  CalendarEventPopover,
  useEventColor,
} from "./events/calendar-event-popover";
import { WorkoutDetails } from "./events/workout-details";

export function useCalendarItems(
  start: Temporal.PlainDate,
  end: Temporal.PlainDate
) {
  const zone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const pending = useAtomValue(googleCalendarsLoadingAtom);
  const tasks = useAtomValue(tasksQueryAtom);
  const windows = monthWindows(start, end, zone);
  const google = useGoogleEvents({ visibleCalendars, windows });
  const hasData = useAtomValue(hasDayDataAtom);
  const { orpc } = useStateConfig();
  const days = useQueries({
    queries: hasData
      ? windows.map((_, months) => {
          const first = start.with({ day: 1 }).add({ months });
          const startDate = first.toString();
          const endDate = first.with({ day: first.daysInMonth }).toString();
          return {
            queryKey: [...DAY_DATA_QUERY_KEY, startDate, endDate],
            queryFn: () => orpc.days.list({ startDate, endDate }),
            staleTime: 600_000,
          };
        })
      : [],
  });
  const activities = days.flatMap((day) => day.data?.activities ?? []);
  const workouts = new Map(
    activities
      .filter((activity) => activity.kind === "workout")
      .map((workout) => [workout.id, workout])
  );
  const taskDays = tasksByDay(tasks.data ?? [], zone);
  return {
    items: {
      ...googleEventsByDay(google.events, calendars, zone),
      allDayTasks: taskDays.allDay,
      tasks: taskDays.timed,
      workouts: workoutSegmentsByDay([...workouts.values()], zone),
    },
    loading:
      pending ||
      tasks.isLoading ||
      google.isLoading ||
      days.some((day) => day.isLoading),
    error: tasks.isError || google.isError || days.some((day) => day.isError),
  };
}

const rowClass =
  "hover:bg-accent focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset";
function When({ item }: { item: DayItem["item"] }) {
  return (
    <span className="text-muted-foreground w-32 shrink-0 text-xs tabular-nums">
      {"segmentStart" in item
        ? formatTimeRange(item.segmentStart, item.segmentEnd)
        : "All day"}
    </span>
  );
}

function TaskRow({
  item,
}: {
  item: Extract<DayItem, { type: "task" | "allDayTask" }>["item"];
}) {
  const { task } = item;
  const { updateTask } = useTasks();
  const done = task.status === "done";
  return (
    <div className="flex items-center gap-3 pl-3">
      <When item={item} />
      <Checkbox
        aria-label={`Done: ${task.title}`}
        checked={done}
        onCheckedChange={(checked) =>
          updateTask.mutate({
            id: task.id,
            scope: "this",
            task: { status: checked ? "done" : "todo" },
          })
        }
      />
      <TaskEditPopover side="bottom" surface="calendar" task={task}>
        <button
          className={cn(
            rowClass,
            "-ml-2",
            done && "text-muted-foreground line-through"
          )}
          type="button"
        >
          <span className="truncate">{task.title}</span>
        </button>
      </TaskEditPopover>
    </div>
  );
}
function EventRow({
  item,
}: {
  item: Extract<DayItem, { type: "event" | "allDay" }>["item"];
}) {
  const color = useEventColor(item.source);
  const { summary, location } = item.source.event;
  return (
    <CalendarEventPopover item={item}>
      <button className={cn(rowClass, "w-full")} type="button">
        <When item={item} />
        <span
          className="bg-muted-foreground mx-1 size-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="min-w-0">
          <span className="block truncate">{summary || "(No title)"}</span>
          {location ? (
            <span className="text-muted-foreground block truncate text-xs">
              {location}
            </span>
          ) : null}
        </span>
      </button>
    </CalendarEventPopover>
  );
}
export function CalendarListRow({ row }: { row: DayItem }) {
  const titleId = useId();
  if (row.type === "task" || row.type === "allDayTask") {
    return <TaskRow item={row.item} />;
  }
  if (row.type !== "workout") {
    return <EventRow item={row.item} />;
  }
  const { item } = row;
  const title = item.title || "Workout";
  return (
    <Popover>
      <PopoverTrigger className={cn(rowClass, "w-full")}>
        <When item={item} />
        <span className="mx-1 size-2 rounded-full bg-(--workout)" />
        {title}
      </PopoverTrigger>
      <PopoverContent aria-labelledby={titleId} className="w-64 gap-0 p-1.5">
        <WorkoutDetails
          details={item.details}
          source={pluginName(item.pluginId)}
          time={formatTimeRange(item.start, item.end)}
          title={title}
          titleId={titleId}
        />
      </PopoverContent>
    </Popover>
  );
}
