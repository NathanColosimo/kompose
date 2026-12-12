import { timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  normalizedGoogleColorsAtomFamily,
  resolveGoogleEventColors,
} from "@kompose/state/atoms/google-colors";
import type {
  AllDayGoogleEvent,
  GoogleEventSource,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ReactElement } from "react";
import { Temporal } from "temporal-polyfill";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { EventEditPopover } from "./event-edit-popover";

export function useEventColor(source: GoogleEventSource) {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  return resolveGoogleEventColors({
    calendarBackgroundColor: source.calendarBackgroundColor,
    colorId: source.event.colorId,
    palette: palette?.event,
  }).background;
}

/** Rows and spanning bars show segments, but edit the entire event. */
export function CalendarEventPopover({
  item,
  ...trigger
}: { item: AllDayGoogleEvent | PositionedGoogleEvent } & (
  | { children: ReactElement }
  | { anchor: HTMLElement; onDismiss: () => void }
)) {
  const zone = useAtomValue(timezoneAtom);
  const { accountId, calendarId, event, accessRole } = item.source;
  const reason = calendarEventEditBlockReason(event, accessRole);
  const start = "date" in item ? startOfDayZoned(item.date, zone) : item.start;
  const end =
    "date" in item
      ? startOfDayZoned(
          event.end.date
            ? Temporal.PlainDate.from(event.end.date)
            : item.date.add({ days: 1 }),
          zone
        )
      : item.end;
  return (
    <EventEditPopover
      accountId={accountId}
      calendarId={calendarId}
      end={zonedDateTimeToDate(end)}
      event={event}
      readOnly={reason !== null}
      readOnlyReason={reason}
      side="bottom"
      start={zonedDateTimeToDate(start)}
      {...("anchor" in trigger
        ? {
            anchor: trigger.anchor,
            open: true,
            onOpenChange: trigger.onDismiss,
          }
        : trigger)}
    />
  );
}
