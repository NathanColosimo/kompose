import { useDraggable } from "@dnd-kit/core";
import { eventTitle } from "@kompose/google-cal/event-title";
import { eventLinks } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { PositionedGoogleEvent } from "@kompose/state/day-items";
import { eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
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
import { durationInMinutes, ownPresses } from "../dnd/helpers";
import type { DragData } from "../dnd/types";
import { GRIP_PROPS } from "../event-position";
import type { BlockDetail } from "./block-content";
import { BlockContent, eventColor } from "./block-content";
import { EventEditPopover } from "./event-edit-popover";
import { useEventBackground } from "./use-event-background";

/** The meeting provider, or else the place, shown under an event's time. */
function eventDetails(event: GoogleEvent): BlockDetail[] {
  const meeting = eventLinks(event).meetingLink;
  if (meeting) {
    return [{ icon: Video, label: meeting.label }];
  }
  const place = event.location?.trim();
  return place ? [{ icon: MapPin, label: place }] : [];
}

export const GoogleCalendarEvent = memo(function GoogleCalendarEventInner({
  source,
  start: shownStart,
  end: shownEnd,
  segmentStart: start,
  segmentEnd: end,
  uncoveredMinutes,
}: PositionedGoogleEvent & { uncoveredMinutes: number }) {
  const { accountId, calendarId, event, accessRole } = source;
  const durationMinutes = Math.round(
    end.since(start).total({ unit: "minutes" })
  );
  const editBlockedReason = calendarEventEditBlockReason(event, accessRole);
  const isEditable = editBlockedReason === null;
  const hasStartEdge = start.equals(shownStart);
  const hasEndEdge = end.equals(shownEnd);
  // One per drawn day: dnd-kit keeps one node per id, so an overnight
  // event's two parts need their own.
  const itemId = eventKey(source);
  const dragId = `${itemId}-${start.toPlainDate()}`;
  const dragged = {
    end: shownEnd,
    itemId,
    source,
    start: shownStart,
    type: "event",
  } as const;
  const { active, attributes, listeners, setNodeRef } = useDraggable({
    attributes: { roleDescription: "event" },
    data: {
      ...dragged,
      grabOffsetMinutes: durationInMinutes(shownStart, start),
      minutes: durationInMinutes(shownStart, shownEnd),
    } satisfies DragData,
    disabled: !isEditable,
    id: dragId,
  });

  const {
    attributes: startAttributes,
    listeners: startListeners,
    setNodeRef: setStartHandleRef,
  } = useDraggable({
    data: { ...dragged, direction: "start" } satisfies DragData,
    disabled: !(isEditable && hasStartEdge),
    id: `${dragId}-resize-start`,
  });

  const {
    attributes: endAttributes,
    listeners: endListeners,
    setNodeRef: setEndHandleRef,
  } = useDraggable({
    data: { ...dragged, direction: "end" } satisfies DragData,
    disabled: !(isEditable && hasEndEdge),
    id: `${dragId}-resize-end`,
  });

  const backgroundColor = useEventBackground(source);
  const title = eventTitle(event);
  const eventColorStyle = eventColor(backgroundColor);
  const details = useMemo(() => eventDetails(event), [event]);

  const eventCard = (
    <div
      className={cn(
        "group pointer-events-auto relative rounded-md pt-px",
        "focus-visible:ring-ring/60 h-full focus-visible:ring-2 focus-visible:outline-none",
        isEditable ? "cursor-grab" : "cursor-default opacity-90",
        active?.data.current?.itemId === itemId ? "opacity-0" : ""
      )}
      ref={setNodeRef}
      title={title}
      {...attributes}
      {...ownPresses(listeners)}
      // A read-only event can't be dragged, but it still opens its details,
      // so it isn't announced as unavailable.
      aria-disabled={false}
      onKeyDown={openOnEnterOrSpace}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A <button> can't hold the lock tooltip (see openOnEnterOrSpace)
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
          title={title}
          uncoveredMinutes={uncoveredMinutes}
        />
        {editBlockedReason ? (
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
          className="after:bg-foreground/45 absolute inset-x-0 top-0 flex h-[min(0.5rem,25%)] cursor-n-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
          ref={setStartHandleRef}
          {...startAttributes}
          {...ownPresses(startListeners)}
          {...GRIP_PROPS}
        />
      ) : null}
      {isEditable && hasEndEdge ? (
        <div
          className="after:bg-foreground/45 absolute inset-x-0 bottom-0 flex h-[min(0.5rem,25%)] cursor-s-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 after:h-1 after:w-6 after:rounded-full after:content-['']"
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
      readOnlyReason={editBlockedReason}
      start={zonedDateTimeToDate(shownStart)}
    >
      {eventCard}
    </EventEditPopover>
  );
});
