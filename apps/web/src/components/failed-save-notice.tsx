import type { CreateEventInput } from "@kompose/api/routers/google-cal/contract";
import type { CreateTaskInput } from "@kompose/api/routers/task/contract";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { createCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import {
  formatDayLabel,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CalendarClockIcon, CalendarIcon, InboxIcon } from "lucide-react";
import type { MouseEvent } from "react";
import type { Temporal } from "temporal-polyfill";
import { newEventWords } from "@/components/calendar/events/event-edit-utils";
import { Button } from "@/components/ui/button";
import type { Added } from "@/hooks/use-last-add";
import { cn } from "@/lib/utils";

const CARD =
  "bg-popover text-popover-foreground flex w-full flex-col rounded-lg border p-4 text-sm shadow-lg [-webkit-app-region:no-drag]";

/** A click leaves focus where it was, so typing carries on there. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** A save that failed, with the words it held, until it's dealt with. */
export function FailedSaveNotice({
  error,
  failed,
  onClose,
}: {
  error: Error;
  failed: FailedSave;
  onClose: () => void;
}) {
  const { data: hasChanged } = useTasksQuery({
    // The desktop command bar has no list, and a failed add needs none.
    enabled: failed.hasChanged !== undefined,
    select: (tasks) => failed.hasChanged?.(tasks) ?? false,
  });
  const close = (event: MouseEvent<HTMLButtonElement>) => {
    // So a second Enter doesn't press it again while the notice fades.
    event.currentTarget.blur();
    onClose();
  };
  return (
    <div className={cn(CARD, "gap-3")}>
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto wrap-anywhere">
        <p className="font-medium">{failed.title}</p>
        <p className="text-muted-foreground">
          {hasChanged
            ? "The task has changed since, so this can't be sent again. You can still copy it."
            : errorMessage(error)}
        </p>
        {failed.notes ? (
          <p className="whitespace-pre-wrap">{failed.notes}</p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2">
        <Button
          onClick={close}
          onMouseDown={keepFocus}
          size="sm"
          variant="ghost"
        >
          Discard
        </Button>
        {hasChanged ? null : (
          <Button
            onClick={(event) => {
              close(event);
              failed.tryAgain();
            }}
            onMouseDown={keepFocus}
            size="sm"
          >
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}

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
        CARD,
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
