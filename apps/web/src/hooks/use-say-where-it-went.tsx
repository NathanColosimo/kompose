import type { Task } from "@kompose/api/routers/task/contract";
import type { TaskSearchDestination } from "@kompose/api/routers/task/presentation";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { googleEventSpan } from "@kompose/google-cal/event-span";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { resolvedVisibleCalendarIdsAtom } from "@kompose/state/atoms/google-data";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { eventKey } from "@kompose/state/day-items";
import { GOOGLE_EVENTS_QUERY_KEY } from "@kompose/state/google-calendar-query-keys";
import { createCommandBarItemOpenRequest } from "@kompose/state/task-search-routing";
import {
  formatDayLabel,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "jotai";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Temporal } from "temporal-polyfill";
import { selectLocalTask } from "@/components/command-bar/command-bar-search-tasks";
import { Button } from "@/components/ui/button";

/**
 * How long a new item gets to be drawn once its list has it. In frames, as a
 * busy phone takes longer for each.
 */
const DRAW_FRAMES = 10;
/** Less of an item than this isn't a line of its title. */
const LINE_PX = 12;

/** Whether the item's block, bar or row (`data-item`) can be seen. */
async function isInSight(
  key: string,
  framesLeft = DRAW_FRAMES
): Promise<boolean> {
  // The days of a repeating event have keys that go on after its own.
  const drawn = [
    ...document.querySelectorAll(`[data-item^="${CSS.escape(key)}"]`),
    // The calendar behind a phone's task list is inert.
  ].filter((element) => !element.closest("[inert]"));
  if (drawn.length === 0) {
    if (framesLeft === 0) {
      return false;
    }
    await new Promise(requestAnimationFrame);
    return isInSight(key, framesLeft - 1);
  }
  return new Promise((resolve) => {
    // Its size leaves out what the scrollers around an item cut off.
    const observer = new IntersectionObserver((entries) => {
      observer.disconnect();
      resolve(entries.some((it) => it.intersectionRect.height >= LINE_PX));
    });
    for (const element of drawn) {
      observer.observe(element);
    }
  });
}

/**
 * A new event's key, as the calendar will have it: a repeating one is drawn
 * by its days, and Google names the first after its start.
 */
function firstKey(
  calendar: { accountId: string; calendarId: string },
  event: GoogleEvent
) {
  const key = eventKey({ ...calendar, event });
  const { date, dateTime } = event.start;
  if (!event.recurrence?.length) {
    return key;
  }
  const start = dateTime
    ? Temporal.Instant.from(dateTime).toString({ smallestUnit: "second" })
    : date;
  return `${key}_${start?.replace(/[-:]/gu, "")}`;
}

/** Says where a new item went, with Open, unless it's in sight. */
export function useSayWhereItWent() {
  const store = useStore();
  const queryClient = useQueryClient();
  const { push } = useRouter();

  async function say(
    title: string,
    itemKey: string,
    start: Temporal.PlainDate | Temporal.ZonedDateTime | null,
    destination: TaskSearchDestination
  ) {
    // A repeat's days come with the refetch after the save.
    const refetches = [TASKS_QUERY_KEY, GOOGLE_EVENTS_QUERY_KEY].flatMap(
      (queryKey) =>
        queryClient
          .getQueryCache()
          .findAll({ fetchStatus: "fetching", queryKey })
          .map((query) => query.promise)
    );
    await Promise.allSettled(refetches);
    if (await isInSight(itemKey)) {
      return;
    }
    const today = store.get(todayPlainDateAtom);
    let where = "Inbox";
    if (start) {
      where =
        start instanceof Temporal.PlainDate
          ? formatDayLabel(start, today)
          : formatScheduledAt(start, today);
    }
    const id = toast(`Added “${title}”`, {
      action:
        destination.kind === "unmapped" ? null : (
          <Button
            className="ml-auto"
            onClick={() => {
              toast.dismiss(id);
              selectLocalTask(
                store,
                createCommandBarItemOpenRequest({ destination, itemKey }),
                window.location.pathname,
                push
              );
            }}
            size="sm"
            variant="outline"
          >
            Open
          </Button>
        ),
      description: where,
    });
  }

  return {
    event(
      calendar: { accountId: string; calendarId: string },
      event: GoogleEvent
    ) {
      const span = googleEventSpan(event, store.get(timezoneAtom));
      if (!span) {
        return;
      }
      const date = span.allDay ? span.start : span.start.toPlainDate();
      const isShown = store
        .get(resolvedVisibleCalendarIdsAtom)
        .some(
          (it) =>
            it.accountId === calendar.accountId &&
            it.calendarId === calendar.calendarId
        );
      say(
        eventTitle(event),
        firstKey(calendar, event),
        span.start,
        isShown
          ? { date, kind: "calendar" }
          : { kind: "unmapped", reason: "Its calendar isn't shown." }
      );
    },
    task(task: Task) {
      const timeZone = store.get(timezoneAtom);
      const { destination } = deriveTaskPresentation(task, {
        now: store.get(nowZonedDateTimeAtom),
        timeZone,
        today: store.get(todayPlainDateAtom),
      });
      const start =
        task.startDate && task.startTime
          ? task.startDate.toZonedDateTime({
              plainTime: task.startTime,
              timeZone,
            })
          : task.startDate;
      say(task.title, task.id, start, destination);
    },
  };
}
