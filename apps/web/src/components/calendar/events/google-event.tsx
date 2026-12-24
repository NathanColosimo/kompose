"use client";

import { useDraggable } from "@dnd-kit/core";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import type { PositionedGoogleEvent } from "@kompose/state/day-items";
import { eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";
import { Lock, MapPin, Video } from "lucide-react";
import { memo, useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { openOnEnterOrSpace } from "@/lib/keyboard";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { ownPresses } from "../dnd/helpers";
import { googleItemKey, useIsItemMoving } from "../dnd/moving-item";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";
import { EventEditPopover } from "./event-edit-popover";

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
  const hasStartEdge = start.equals(shownStart);
  const hasEndEdge = end.equals(shownEnd);
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // event's two parts need their own.
  const dragId = `google-event-${accountId}-${calendarId}-${event.id}-${start.toPlainDate()}`;

  const isMoving = useIsItemMoving(
    googleItemKey(accountId, calendarId, event.id)
  );
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    attributes: { roleDescription: "event" },
    data: {
      accountId,
      calendarId,
      end: shownEnd,
      event,
      grabOffsetMinutes: start.since(shownStart).total({ unit: "minutes" }),
      start: shownStart,
      type: "google-event",
    },
    disabled: !isEditable,
    id: dragId,
  });

  const {
    attributes: startAttributes,
    listeners: startListeners,
    setNodeRef: setStartHandleRef,
  } = useDraggable({
    data: {
      accountId,
      calendarId,
      direction: "start",
      end: shownEnd,
      event,
      start: shownStart,
      type: "google-event-resize",
    },
    disabled: !(isEditable && hasStartEdge),
    id: `${dragId}-resize-start`,
  });

  const {
    attributes: endAttributes,
    listeners: endListeners,
    setNodeRef: setEndHandleRef,
  } = useDraggable({
    data: {
      accountId,
      calendarId,
      direction: "end",
      end: shownEnd,
      event,
      start: shownStart,
      type: "google-event-resize",
    },
    disabled: !(isEditable && hasEndEdge),
    id: `${dragId}-resize-end`,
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
        "group pointer-events-auto relative rounded-md pt-px",
        "focus-visible:ring-ring/60 h-full focus-visible:ring-2 focus-visible:outline-none",
        isEditable ? "cursor-grab" : "cursor-default opacity-90",
        isDragging || isMoving ? "opacity-0" : ""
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
      {isEditable && hasStartEdge ? (
        <div
          className="after:bg-foreground/45 absolute inset-x-0 -top-1 flex h-3 cursor-n-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
          ref={setStartHandleRef}
          {...startAttributes}
          {...ownPresses(startListeners)}
          {...GRIP_PROPS}
        />
      ) : null}
      {isEditable && hasEndEdge ? (
        <div
          className="after:bg-foreground/45 absolute inset-x-0 -bottom-1 flex h-3 cursor-s-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
          ref={setEndHandleRef}
          {...endAttributes}
          {...ownPresses(endListeners)}
          {...GRIP_PROPS}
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
      // An overnight event's second day has an editor too.
      requestKey={
        start.toPlainDate().equals(shownStart.toPlainDate())
          ? eventKey({ accountId, calendarId, event })
          : undefined
      }
      start={zonedDateTimeToDate(shownStart)}
    >
      {eventCard}
    </EventEditPopover>
  );
});

export const GoogleCalendarEventPreview = memo(
  function GoogleCalendarEventPreviewInner({
    event,
    start,
    end,
    accountId,
    calendarId,
  }: {
    event: GoogleEvent;
    start: Temporal.ZonedDateTime;
    end: Temporal.ZonedDateTime;
    accountId: string;
    calendarId: string;
  }) {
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
    const durationMinutes = Math.max(
      1,
      Math.round(end.since(start).total({ unit: "minutes" }))
    );
    const isShortEvent = durationMinutes <= 15;
    const shortEventHeight = (15 / 60) * PIXELS_PER_HOUR;

    return (
      <div
        className="w-48 cursor-grabbing rounded-md shadow-lg"
        style={isShortEvent ? { height: shortEventHeight } : undefined}
      >
        <div
          className={cn(
            "event-surface rounded-[5px] pr-1.5 pl-2",
            isShortEvent ? "h-full py-0" : "py-1"
          )}
          style={eventColor(backgroundColor)}
        >
          <BlockContent
            end={end}
            start={start}
            title={event.summary || "(No title)"}
          />
        </div>
      </div>
    );
  }
);
