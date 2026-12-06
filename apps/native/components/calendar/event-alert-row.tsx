import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import { useAtomValue } from "jotai";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import { FormMenu, FormRow } from "@/components/form/form";
import {
  alertChoice,
  alertMenu,
  remindersFor,
} from "@/components/reminders/event-alerts";

/**
 * The event page's Alert row: when Google reminds of the event, which is
 * when this phone alerts. It saves with the event, to Google, so the web
 * and Google Calendar show the same. See documents/mobile-event-editor.md.
 */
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
  const { chip, options } = alertMenu({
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
          value={alertChoice(draft.reminders)}
        />
      }
    />
  );
}
