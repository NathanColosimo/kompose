import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import { useAtomValue } from "jotai";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import { FormMenu, FormRow } from "@/components/form/form";
import { alertMenu, remindersFor } from "@/components/reminders/event-alerts";

export function EventAlertRow({
  draft,
  updateDraft,
}: {
  draft: EventDraft;
  updateDraft: (updater: (current: EventDraft) => EventDraft) => void;
}) {
  const calendar = useAtomValue(googleCalendarsDataAtom).find(
    (candidate) =>
      candidate.accountId === draft.calendar.accountId &&
      candidate.calendar.id === draft.calendar.calendarId
  )?.calendar;
  const { chip, options, value } = alertMenu({
    allDay: draft.allDay,
    calendar,
    reminders: draft.reminders,
  });
  return (
    <FormRow
      label="Alert"
      trailing={
        <FormMenu
          accessibilityLabel="Alert"
          label={chip}
          onChange={(choice) => {
            // Several alerts stay as they are when picked again.
            if (choice !== "several") {
              updateDraft((current) => ({
                ...current,
                reminders: remindersFor(choice, current.reminders),
              }));
            }
          }}
          options={options}
          value={value}
        />
      }
    />
  );
}
