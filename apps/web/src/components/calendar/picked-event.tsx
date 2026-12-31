import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { ItemsByDay } from "@kompose/state/day-items";
import { eventKey } from "@kompose/state/day-items";
import { useAtomValue, useSetAtom } from "jotai";
import { useRef } from "react";
import { Temporal } from "temporal-polyfill";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { bringIntoView } from "@/lib/popover-trigger";
import { cn } from "@/lib/utils";
import type { PickedEvent as Picked } from "@/state/command-bar";
import { pickedEventAtom } from "@/state/command-bar";
import { wallTimeTop } from "./constants";
import { editorTimes } from "./event-list-row";
import { EventEditPopover } from "./events/event-edit-popover";

/**
 * The editor of an event picked in the command bar, beside its time in its
 * day. Its block can't open it: that can be behind "+3", or not loaded yet.
 */
export function PickedEvent({
  date,
  items,
}: {
  date: Temporal.PlainDate;
  items: ItemsByDay;
}) {
  const picked = useAtomValue(pickedEventAtom);
  const timeZone = useAtomValue(timezoneAtom);
  if (!picked) {
    return null;
  }
  const start = Temporal.Instant.fromEpochMilliseconds(
    picked.start.getTime()
  ).toZonedDateTimeISO(timeZone);
  if (!start.toPlainDate().equals(date)) {
    return null;
  }
  // Its block can be dragged under the open editor, whose save would put the
  // picked times back.
  const item = [...items.timed.values(), ...items.allDay.values()]
    .flat()
    .find(({ source }) => eventKey(source) === eventKey(picked));
  return (
    <PickedEventEditor
      key={picked.event.id}
      picked={
        item
          ? {
              ...picked,
              ...editorTimes(
                "date" in item
                  ? { item, type: "allDay" }
                  : { item, type: "event" },
                timeZone
              ),
              event: item.source.event,
            }
          : picked
      }
      top={wallTimeTop(start)}
    />
  );
}

function PickedEventEditor({ picked, top }: { picked: Picked; top: number }) {
  const setPicked = useSetAtom(pickedEventAtom);
  const anchorRef = useRef<HTMLDivElement>(null);
  // Not before the calendar, which can open with it, has scrolled its hours.
  useMountEffect(() => bringIntoView(anchorRef.current));
  return (
    <EventEditPopover {...picked} onOpenChange={() => setPicked(null)} open>
      <div
        // An all-day event is above the hours, wherever they're scrolled to.
        // The editor has no room beside a day as wide as the Day view's.
        className={cn(
          "max-w-56",
          picked.event.start.date ? "sticky top-0" : "absolute inset-x-0"
        )}
        ref={anchorRef}
        style={picked.event.start.date ? undefined : { top }}
      />
    </EventEditPopover>
  );
}
