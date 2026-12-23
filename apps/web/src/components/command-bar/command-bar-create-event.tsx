"use client";

import { pastelizeColor } from "@kompose/google-cal/colors";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { useStateConfig } from "@kompose/state/config";
import type { EventTimes } from "@kompose/state/event-reading";
import { readEventTitle, readOnDay } from "@kompose/state/event-reading";
import { draftTimes } from "@kompose/state/google-event-times";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { useAtomValue } from "jotai";
import { CalendarIcon, CalendarPlusIcon, RepeatIcon } from "lucide-react";
import { useTransition } from "react";
import { Temporal } from "temporal-polyfill";
import { DEFAULT_EVENT_DURATION_MINUTES } from "@/components/calendar/event-creation/use-event-creation";
import { newEventWords } from "@/components/calendar/events/event-edit-utils";
import { keyboardCreateStart } from "@/components/calendar/keyboard-create-start";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { useNewEventCalendar } from "@/hooks/use-new-event-calendar";
import { useMagicTask } from "@/lib/use-magic-task";
import { PreviewBadge, smartFieldClassName } from "./command-bar-create-task";

/** No task tags: "#work" stays in the event's name, as on the calendar. */
const NO_TAGS: TagOption[] = [];
const LENGTH = Temporal.Duration.from({
  minutes: DEFAULT_EVENT_DURATION_MINUTES,
});

/** The event `text` names. What it doesn't say is as in the calendar's own new event. */
function readEvent(
  text: string,
  read: ParsedTask | null,
  now: Temporal.ZonedDateTime
) {
  const start = keyboardCreateStart({
    length: LENGTH,
    now,
    visibleDays: [now.toPlainDate()],
  });
  const end = start.add(LENGTH);
  const slot: EventTimes = {
    allDay: false,
    endDate: end.toPlainDate(),
    endTime: end.toPlainTime(),
    recurrence: [],
    startDate: start.toPlainDate(),
    startTime: start.toPlainTime(),
  };
  const { draft, title } = readEventTitle(
    slot,
    read && readOnDay(read, { startTime: slot.startTime }, now),
    now.timeZoneId
  );
  const times = draftTimes(draft, now.timeZoneId, now.timeZoneId);
  return {
    end: times.end,
    recurrence: draft.recurrence.length > 0 ? draft.recurrence : undefined,
    start: times.start,
    summary: title ?? text,
  };
}

/** For the desktop popup, which has no calendar to open the event's editor on. */
export function CommandBarCreateEvent({
  onCreated,
  search,
}: {
  onCreated: () => void;
  search: string;
}) {
  const text = search.trim();
  const magic = useMagicTask(text, NO_TAGS);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const { blockedReason, calendar } = useNewEventCalendar();
  const { createEvent } = useGoogleEventMutations();
  const { notifyError } = useStateConfig();
  const [resolving, startResolving] = useTransition();

  if (!(text && calendar)) {
    return (
      <CommandEmpty>
        {blockedReason ??
          "Describe an event, like “lunch with Sam tomorrow 1pm for 1h”"}
      </CommandEmpty>
    );
  }

  const event = readEvent(text, magic.parse.task, now);
  const { repeat, when } = newEventWords(event, timeZone);
  const smartClassName = smartFieldClassName(magic.parse);

  const add = (read: ParsedTask | null) => {
    const input = {
      accountId: calendar.accountId,
      calendarId: calendar.calendar.id,
      event: readEvent(text, read, Temporal.Now.zonedDateTimeISO(timeZone)),
      failureMessage: null,
    };
    // The popup can close before the answer comes, and `mutate` tells only a
    // component that's still there.
    const send = () => {
      createEvent.mutateAsync(input).catch((error: Error) =>
        notifyError?.(error, {
          title: `Couldn't add “${text}”`,
          tryAgain: send,
        })
      );
    };
    send();
  };

  const handleCreate = () => {
    if (resolving) {
      return;
    }
    // Clearing the input removes this item before the next keypress.
    onCreated();
    if (magic.parse.status === "done") {
      add(magic.parse.task);
      return;
    }
    // Enter can beat the parse (or the model download); wait for it.
    startResolving(async () => {
      add(await magic.resolve());
    });
  };

  return (
    <CommandGroup heading="Create event">
      {/* The typed text, so the row stays selected as its label changes. */}
      <CommandItem onSelect={handleCreate} value={text}>
        <CalendarPlusIcon className="text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-medium">{event.summary}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <PreviewBadge className={smartClassName}>
              <CalendarIcon className="size-3.5" />
              {when}
            </PreviewBadge>
            {repeat && (
              <PreviewBadge className={smartClassName}>
                <RepeatIcon className="size-3.5" />
                {repeat}
              </PreviewBadge>
            )}
            <PreviewBadge className="min-w-0">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: pastelizeColor(
                    calendar.calendar.backgroundColor
                  ),
                }}
              />
              <span className="truncate">{calendar.calendar.summary}</span>
            </PreviewBadge>
          </div>
        </div>
      </CommandItem>
    </CommandGroup>
  );
}
