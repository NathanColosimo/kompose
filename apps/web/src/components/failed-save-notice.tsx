import type { CreateTaskInput } from "@kompose/api/routers/task/contract";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import {
  formatDayLabel,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CalendarClockIcon, CalendarIcon, InboxIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatPlainDate } from "@/lib/temporal-utils";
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

/** What the command bar just added, and where to find it. */
export function AddedNotice({
  children,
  className,
  task: { dueDate, recurrence, startDate, startTime, title },
}: {
  /** At its end. */
  children?: ReactNode;
  className?: string;
  task: CreateTaskInput;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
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
  return (
    // Fades in, so an add that fails at once doesn't first flash as added.
    <div
      className={cn(
        CARD,
        "fade-in-0 animate-in flex-row items-center gap-3 duration-200",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="line-clamp-2 font-medium wrap-anywhere">
          Added “{title}”
        </p>
        <p className="text-muted-foreground flex items-center gap-1.5">
          <Icon className="size-3.5" />
          {where}
          {recurrence && ` · ${getTaskRecurrenceDisplayText(recurrence)}`}
          {dueDate &&
            ` · Due ${formatPlainDate(dueDate, { day: "numeric", month: "short", weekday: "short" })}`}
        </p>
      </div>
      {children}
    </div>
  );
}
