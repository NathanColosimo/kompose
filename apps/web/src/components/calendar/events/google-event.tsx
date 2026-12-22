"use client";

import { useDraggable } from "@dnd-kit/core";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import type {
  GoogleEventSource,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import {
  calendarEventEditBlockReason,
  OPTIMISTIC_EVENT_ID,
} from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";
import { Lock, MapPin, Video } from "lucide-react";
import { memo, useMemo } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { openOnEnterOrSpace } from "@/lib/keyboard";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { ownPresses } from "../dnd/helpers";
import { googleItemKey, PICKED_UP, useIsItemMoving } from "../dnd/moving-item";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";
import { EventEditPopover } from "./event-edit-popover";
import { ResizeGrip } from "./resize-grip";

/** The meeting provider, or else the place, shown under an event's time. */
function eventDetails(event: GoogleEvent): BlockDetail[] {
  const meeting = extractMeetingLink(event);
  if (meeting) {
    return [{ icon: Video, label: meeting.label }];
  }
  const place = event.location?.trim();
  return place ? [{ icon: MapPin, label: place }] : [];
}

export const GoogleCalendarEvent = memo(function GoogleCalendarEventInner({
  source: {
    accountId,
    calendarId,
    event,
    accessRole,
    calendarBackgroundColor,
    calendarForegroundColor,
  },
  start: shownStart,
  end: shownEnd,
  segmentStart: start,
  segmentEnd: end,
  uncoveredMinutes,
}: PositionedGoogleEvent & { uncoveredMinutes: number }) {
  const durationMinutes = Math.max(
    1,
    Math.round(end.since(start).total({ unit: "minutes" }))
  );
  const editBlockedReason = calendarEventEditBlockReason(event, accessRole);
  const isEditable = editBlockedReason === null;
  // Not before Google's answer, which gives it the id a save needs.
  const canDrag = isEditable && !event.id.startsWith(OPTIMISTIC_EVENT_ID);
  const dragged = {
    accountId,
    calendarId,
    end: shownEnd,
    event,
    start: shownStart,
  };
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // event's two parts need their own.
  const dragId = `google-event-${accountId}-${calendarId}-${event.id}-${start.toPlainDate()}`;

  const isMoving = useIsItemMoving(
    googleItemKey(accountId, calendarId, event.id)
  );
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    attributes: { roleDescription: "event" },
    data: {
      ...dragged,
      grabOffsetMinutes: start.since(shownStart).total({ unit: "minutes" }),
      type: "google-event",
    },
    disabled: !canDrag,
    id: dragId,
  });

  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(accountId)
  );
  const { background: backgroundColor } = resolveGoogleEventColors({
    calendarBackgroundColor,
    calendarForegroundColor,
    colorId: event.colorId,
    palette: normalizedPalette?.event,
  });

  const eventColorStyle = eventColor(backgroundColor);
  const details = useMemo(() => eventDetails(event), [event]);

  const eventCard = (
    // biome-ignore lint/a11y/useSemanticElements: a button can't hold the lock tooltip (see openOnEnterOrSpace)
    <div
      className={cn(
        "group pointer-events-auto relative rounded-md pt-px select-none",
        "focus-visible:ring-ring/60 h-full focus-visible:ring-2 focus-visible:outline-none",
        isEditable ? "cursor-grab" : "cursor-default opacity-90",
        isDragging ? PICKED_UP : "",
        isMoving ? "opacity-0" : ""
      )}
      ref={setNodeRef}
      title={event.summary || "(No title)"}
      {...attributes}
      {...ownPresses(listeners)}
      // A read-only event can't be dragged, but it still opens its details,
      // so it isn't announced as unavailable.
      aria-disabled={false}
      onKeyDown={openOnEnterOrSpace}
      role="button"
      tabIndex={0}
    >
      <div
        className={cn(
          "event-surface h-full overflow-clip rounded-[5px] pr-1.5 pl-2",
          Math.min(durationMinutes, uncoveredMinutes) < 30 ? "py-0" : "py-1",
          isEditable ? "" : "pr-5"
        )}
        style={eventColorStyle}
      >
        <BlockContent
          details={details}
          end={end}
          shownEnd={shownEnd}
          shownStart={shownStart}
          start={start}
          title={event.summary || "(No title)"}
          uncoveredMinutes={uncoveredMinutes}
        />
        {!isEditable && editBlockedReason ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="bg-background/70 text-foreground/70 absolute top-1 right-1 inline-flex size-4 items-center justify-center rounded-full">
                <Lock className="size-2.5" />
                <span className="sr-only">{editBlockedReason}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p>{editBlockedReason}</p>
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {canDrag && start.equals(shownStart) ? (
        <ResizeGrip
          blockId={dragId}
          data={{ ...dragged, direction: "start", type: "google-event-resize" }}
        />
      ) : null}
      {canDrag && end.equals(shownEnd) ? (
        <ResizeGrip
          blockId={dragId}
          data={{ ...dragged, direction: "end", type: "google-event-resize" }}
        />
      ) : null}
    </div>
  );

  return (
    <EventEditPopover
      accountId={accountId}
      calendarId={calendarId}
      end={zonedDateTimeToDate(shownEnd)}
      event={event}
      readOnly={!isEditable}
      readOnlyReason={editBlockedReason}
      start={zonedDateTimeToDate(shownStart)}
    >
      {eventCard}
    </EventEditPopover>
  );
});

/** The dragged event (DragPreview), looking as its block does at rest. */
export function GoogleCalendarEventPreview({
  accountId,
  calendarId,
  end,
  event,
  segmentEnd,
  segmentStart,
  start,
}: Omit<PositionedGoogleEvent, "source"> &
  Pick<GoogleEventSource, "accountId" | "calendarId" | "event">) {
  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(accountId)
  );
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const calendar = calendars.find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  );
  const { background: backgroundColor } = resolveGoogleEventColors({
    calendarBackgroundColor: calendar?.calendar.backgroundColor,
    calendarForegroundColor: calendar?.calendar.foregroundColor,
    colorId: event.colorId,
    palette: normalizedPalette?.event,
  });
  const isShort =
    segmentEnd.since(segmentStart).total({ unit: "minutes" }) < 30;
  return (
    <div className="h-full pt-px">
      <div
        className={cn(
          "event-surface h-full overflow-clip rounded-[5px] pr-1.5 pl-2",
          isShort ? "py-0" : "py-1"
        )}
        style={eventColor(backgroundColor)}
      >
        <BlockContent
          details={eventDetails(event)}
          end={segmentEnd}
          shownEnd={end}
          shownStart={start}
          start={segmentStart}
          title={event.summary || "(No title)"}
        />
      </div>
    </div>
  );
}
