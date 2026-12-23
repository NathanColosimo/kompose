import {
  formatAllDayWhen,
  formatEventWhen,
  moveEventStart,
} from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";

export function withEventEdits(
  base: EventDraft,
  edits: EventEdits = {}
): EventDraft {
  const draft = { ...base, ...edits };
  if (base.mode === "create" && (edits.startDate || edits.startTime)) {
    const moved = moveEventStart(base, {
      date: edits.startDate,
      time: !base.allDay && edits.startTime ? edits.startTime : undefined,
    });
    draft.endDate = edits.endDate ?? moved.endDate;
    if (edits.endTime === undefined && !base.allDay) {
      draft.endTime = moved.endTime;
    }
  }
  const endDate =
    Temporal.PlainDate.compare(draft.endDate, draft.startDate) < 0
      ? draft.startDate
      : draft.endDate;
  const endsEarlyThatDay =
    !draft.allDay &&
    draft.startTime !== null &&
    draft.endTime !== null &&
    endDate.equals(draft.startDate) &&
    Temporal.PlainTime.compare(draft.endTime, draft.startTime) < 0;
  return {
    ...draft,
    endDate,
    endTime: endsEarlyThatDay ? draft.startTime : draft.endTime,
  };
}

export function describeWhen(draft: EventDraft, timeZone: string): string {
  if (draft.allDay || !(draft.startTime && draft.endTime)) {
    return formatAllDayWhen(draft.startDate, draft.endDate);
  }
  return formatEventWhen(
    draft.startDate.toZonedDateTime({ plainTime: draft.startTime, timeZone }),
    draft.endDate.toZonedDateTime({ plainTime: draft.endTime, timeZone })
  );
}
