"use client";

import { useDraggable } from "@dnd-kit/core";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import type { ItemLayout } from "@kompose/state/collision-utils";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { formatTimeRange } from "@kompose/state/temporal-utils";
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
import {
  isoStringToZonedDateTime,
  zonedDateTimeToDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "../constants";
import { googleItemKey, useIsItemMoving } from "../dnd/moving-item";
import {
  BLOCK_RAISE_CLASS,
  blockHorizontalStyle,
  blockStackStyle,
  calculateEventPosition,
  GRIP_PROPS,
} from "../event-position";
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

interface GoogleCalendarEventProps {
  accountId: string;
  calendarId: string;
  end: Temporal.ZonedDateTime;
  event: GoogleEvent;
  /** Placement among overlapping items on its day. */
  layout?: ItemLayout;
  start: Temporal.ZonedDateTime;
}

export const GoogleCalendarEvent = memo(function GoogleCalendarEventInner({
  event,
  start,
  end,
  accountId,
  calendarId,
  layout,
}: GoogleCalendarEventProps) {
  const durationMinutes = Math.max(
    1,
    Math.round(end.since(start).total({ unit: "minutes" }))
  );
  const calendars = useAtomValue(googleCalendarsDataAtom);
  // The event's calendar: its colors, and whether the user can write to it.
  const calendar = calendars.find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  );
  const accessRole = calendar?.calendar.accessRole;
  const editBlockedReason = calendarEventEditBlockReason(event, accessRole);
  const isEditable = editBlockedReason === null;
  // An overnight event is drawn as one part per day (start/end). Its text,
  // editor, and drags use the whole event's times, so editing or moving
  // the second day's part never cuts the event at midnight.
  const shownStart = event.start.dateTime
    ? isoStringToZonedDateTime(event.start.dateTime, start.timeZoneId)
    : start;
  const shownEnd = event.end.dateTime
    ? isoStringToZonedDateTime(event.end.dateTime, end.timeZoneId)
    : end;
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

  const { top, height } = calculateEventPosition(start, durationMinutes);

  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(accountId)
  );
  const { background: backgroundColor } = resolveGoogleEventColors({
    calendarBackgroundColor: calendar?.calendar.backgroundColor,
    calendarForegroundColor: calendar?.calendar.foregroundColor,
    colorId: event.colorId,
    palette: normalizedPalette?.event,
  });

  const style: React.CSSProperties = {
    ...blockHorizontalStyle(layout),
    height,
    position: "absolute",
    top,
    ...blockStackStyle(layout?.zIndex),
  };

  const eventColorStyle = eventColor(backgroundColor);
  const details = useMemo(() => eventDetails(event), [event]);

  const eventCard = (
    // biome-ignore lint/a11y/useSemanticElements: a button can't hold the lock tooltip (see openOnEnterOrSpace)
    <div
      className={cn(
        "group bg-background pointer-events-auto relative rounded-md p-px",
        BLOCK_RAISE_CLASS,
        isEditable ? "cursor-grab" : "cursor-default opacity-90",
        isDragging || isMoving ? "opacity-0" : ""
      )}
      ref={setNodeRef}
      style={style}
      // The full title and time on hover, for blocks too narrow to show them.
      title={[
        event.summary || "(No title)",
        formatTimeRange(shownStart, shownEnd),
        editBlockedReason,
      ]
        .filter(Boolean)
        .join(" · ")}
      {...attributes}
      {...listeners}
      // A read-only event can't be dragged, but it still opens its details,
      // so it isn't announced as unavailable.
      aria-disabled={false}
      onKeyDown={openOnEnterOrSpace}
      role="button"
      tabIndex={0}
    >
      <div
        className={cn(
          "event-surface h-full overflow-hidden rounded-[5px] pr-1.5 pl-2",
          Math.min(
            durationMinutes,
            layout?.uncoveredMinutes ?? durationMinutes
          ) < 30
            ? "py-0"
            : "py-1",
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
          uncoveredMinutes={layout?.uncoveredMinutes}
        />
        {!isEditable && editBlockedReason ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="bg-background/70 text-foreground/70 absolute top-1 right-1 inline-flex size-4 items-center justify-center rounded-full"
                title=""
              >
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
          {...startListeners}
          {...GRIP_PROPS}
        />
      ) : null}
      {isEditable && hasEndEdge ? (
        <div
          className="after:bg-foreground/45 absolute inset-x-0 -bottom-1 flex h-3 cursor-s-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
          ref={setEndHandleRef}
          {...endAttributes}
          {...endListeners}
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
        className="bg-background w-48 cursor-grabbing rounded-md p-px shadow-lg"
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
