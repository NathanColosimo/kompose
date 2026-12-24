import type { CreateEventInput } from "@kompose/api/routers/google-cal/contract";
import type { CreateTaskInput } from "@kompose/api/routers/task/contract";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { createCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import {
  formatDayLabel,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CalendarClockIcon, CalendarIcon, InboxIcon } from "lucide-react";
import type { Temporal } from "temporal-polyfill";
import { newEventWords } from "@/components/calendar/events/event-edit-utils";
import { NOTICE_CARD } from "@/components/failed-save-notice";
import { Button } from "@/components/ui/button";
import type { Added } from "@/hooks/use-last-add";
import { cn } from "@/lib/utils";

function addedTask(
  { dueDate, recurrence, startDate, startTime, title }: CreateTaskInput,
  today: Temporal.PlainDate,
  timeZone: string
) {
  let Icon = InboxIcon;
  let where = "Inbox";
  if (startDate && startTime) {
    Icon = CalendarIcon;
    where = formatScheduledAt(
      startDate.toZonedDateTime({ plainTime: startTime, timeZone }),
      today
    );
  } else if (startDate) {
    Icon = CalendarClockIcon;
    where = formatDayLabel(startDate, today);
  }
  return {
    facts: [
      where,
      recurrence && getTaskRecurrenceDisplayText(recurrence),
      dueDate && `Due ${formatDayLabel(dueDate, today)}`,
    ],
    Icon,
    title,
  };
}

function addedEvent(event: CreateEventInput["event"], timeZone: string) {
  const { repeat, when } = newEventWords(event, timeZone);
  return { facts: [when, repeat], Icon: CalendarIcon, title: event.summary };
}

/** What the command bar just added, and where to find it. */
export function AddedNotice({
  added,
  className,
  onOpen,
  waiting,
}: {
  added: Added;
  className?: string;
  onOpen: (request: CommandBarTaskOpenRequest) => void;
  /** How many tasks wait for the connection, with this one. */
  waiting: number;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { facts, Icon, title } =
    added.kind === "task"
      ? addedTask(added.task, today, timeZone)
      : addedEvent(added.event, timeZone);
  return (
    // Fades in, so an add that fails at once doesn't first flash as added.
    <div
      className={cn(
        NOTICE_CARD,
        "flex-row items-center gap-3 transition-opacity duration-200 starting:opacity-0",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="line-clamp-2 font-medium wrap-anywhere">
          Added “{title}”
        </p>
        <p className="text-muted-foreground flex items-center gap-1.5">
          <Icon className="size-3.5 shrink-0" />
          {facts.filter(Boolean).join(" · ")}
        </p>
        {waiting > 0 && (
          <p>
            {waiting === 1
              ? "Not saved yet. It will be once you're back online."
              : `${waiting} tasks aren't saved yet. They will be once you're back online.`}
          </p>
        )}
      </div>
      {added.kind === "task" && (
        <OpenAddedTask id={added.savedId} onOpen={onOpen} />
      )}
    </div>
  );
}

/**
 * Goes to the task and opens its editor. There once the task is saved, until
 * it's deleted.
 */
function OpenAddedTask({
  id,
  onOpen,
}: {
  id: string | undefined;
  onOpen: (request: CommandBarTaskOpenRequest) => void;
}) {
  const task = useAtomValue(tasksQueryAtom).data?.find(
    (each) => each.id === id
  );
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const destination =
    task && deriveTaskPresentation(task, { now, timeZone, today }).destination;
  const canOpen = destination && destination.kind !== "unmapped";
  return (
    <Button
      className="transition-opacity disabled:opacity-0"
      disabled={!canOpen}
      onClick={() => {
        if (canOpen) {
          onOpen(
            createCommandBarTaskOpenRequest({ destination, taskId: task.id })
          );
        }
      }}
      size="sm"
      variant="outline"
    >
      Open
    </Button>
  );
}
