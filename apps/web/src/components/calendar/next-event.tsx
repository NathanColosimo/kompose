import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  monthWindows,
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { resolvedVisibleCalendarIdsAtom } from "@kompose/state/atoms/google-data";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { formatDuration } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { Video } from "lucide-react";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";

/** An event that has begun stays this long, for whoever joins late. */
const LATE_MS = 10 * 60_000;

/** The event today that starts closest to now, and the milliseconds until then. */
export function nextEvent(
  events: { event: GoogleEvent }[],
  now: Temporal.ZonedDateTime
) {
  const tomorrow = now.add({ days: 1 }).startOfDay().epochMilliseconds;
  let next: { event: GoogleEvent; wait: number } | undefined;
  for (const { event } of events) {
    // An all-day event has no times, and passes none of these comparisons.
    const start = Date.parse(event.start.dateTime ?? "");
    const end = Date.parse(event.end.dateTime ?? "");
    const wait = start - now.epochMilliseconds;
    if (
      wait > -LATE_MS &&
      (!next || Math.abs(wait) < Math.abs(next.wait)) &&
      start < tomorrow &&
      end > now.epochMilliseconds &&
      eventReply(event) !== "declined"
    ) {
      next = { event, wait };
    }
  }
  return next;
}

export function startsIn(wait: number) {
  if (wait <= 0) {
    return "now";
  }
  const minutes = Math.ceil(wait / 60_000);
  return minutes < 60 ? `in ${minutes} min` : `in ${formatDuration(minutes)}`;
}

/** In the middle of the calendar's toolbar, once there is room for it. */
export function NextEvent() {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  // Today's month, whichever days the calendar shows.
  const windows = useMemo(
    () => monthWindows(today, today, timeZone),
    [today, timeZone]
  );
  const { events, isLoading } = useGoogleEvents({
    visibleCalendars: useAtomValue(resolvedVisibleCalendarIdsAtom),
    windows,
  });
  const next = nextEvent(events, useAtomValue(nowZonedDateTimeAtom));
  // Until every calendar has loaded, another one may have a sooner event.
  if (isLoading || !next) {
    return null;
  }

  const title = eventTitle(next.event);
  const meeting = extractMeetingLink(next.event);
  return (
    <div className="mx-3 hidden min-w-0 flex-1 justify-center @4xl:flex">
      <div className="bg-card flex h-8 min-w-0 items-center gap-2 rounded-lg border px-3 text-sm has-[a]:pr-1">
        <span className="truncate font-medium" title={title}>
          {title}
        </span>
        <span className="text-muted-foreground shrink-0 tabular-nums">
          {startsIn(next.wait)}
        </span>
        {meeting ? (
          <Button asChild className="ml-1" size="sm">
            <a href={meeting.url} rel="noreferrer" target="_blank">
              <Video />
              Join
            </a>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
