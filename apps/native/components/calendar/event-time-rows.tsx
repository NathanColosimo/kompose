import { moveEventStart } from "@kompose/state/temporal-utils";
import { Switch } from "react-native";
import type { Temporal } from "temporal-polyfill";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
} from "@/components/calendar/event-times";
import {
  animateFormLayout,
  FormChip,
  FormDatePicker,
  FormDrawer,
  FormRow,
} from "@/components/form/form";
import { useColor } from "@/hooks/use-color";
import {
  dateToPlainDate,
  dateToPlainTime,
  formatDayLabel,
  formatPlainTime,
  plainDateToDate,
  plainTimeToDate,
} from "@/lib/time-format";

export type EventTimePicker = "endDate" | "endTime" | "startDate" | "startTime";

/**
 * The All day, Starts and Ends rows. They sit in the schedule section, so
 * they render as a fragment. An all-day event shows no times, and a time
 * wheel left open closes with them.
 */
export function EventTimeRows({
  draft,
  openPicker,
  today,
  togglePicker,
  updateDraft,
}: {
  draft: EventDraft;
  openPicker: EventTimePicker | null;
  today: Temporal.PlainDate;
  togglePicker: (picker: EventTimePicker) => void;
  updateDraft: (updater: (current: EventDraft) => EventDraft) => void;
}) {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");
  const startTime = draft.allDay ? null : draft.startTime;
  const endTime = draft.allDay ? null : draft.endTime;

  // Moving the start keeps the event's length.
  function moveStart(next: {
    date?: Temporal.PlainDate;
    time?: Temporal.PlainTime;
  }) {
    updateDraft((current) => {
      const moved = moveEventStart(current, next);
      return {
        ...current,
        endDate: moved.endDate,
        endTime: moved.endTime,
        startDate: moved.startDate,
        startTime: moved.startTime,
      };
    });
  }

  return (
    <>
      <FormRow
        label="All day"
        trailing={
          <Switch
            accessibilityLabel="All day"
            onValueChange={(allDay) => {
              animateFormLayout();
              updateDraft((current) => ({
                ...current,
                allDay,
                endTime: current.endTime ?? DEFAULT_END_TIME,
                startTime: current.startTime ?? DEFAULT_START_TIME,
              }));
            }}
            thumbColor={draft.allDay ? backgroundColor : undefined}
            trackColor={{ true: textColor }}
            value={draft.allDay}
          />
        }
      />
      <FormRow
        label="Starts"
        trailing={
          <>
            <FormChip
              accessibilityLabel={`Start date, ${formatDayLabel(draft.startDate, today)}`}
              active={openPicker === "startDate"}
              onPress={() => togglePicker("startDate")}
            >
              {formatDayLabel(draft.startDate, today)}
            </FormChip>
            {startTime ? (
              <FormChip
                accessibilityLabel={`Start time, ${formatPlainTime(startTime)}`}
                active={openPicker === "startTime"}
                onPress={() => togglePicker("startTime")}
              >
                {formatPlainTime(startTime)}
              </FormChip>
            ) : null}
          </>
        }
      >
        <FormDrawer open={openPicker === "startDate"}>
          <FormDatePicker
            mode="date"
            onChange={(date) => moveStart({ date: dateToPlainDate(date) })}
            value={plainDateToDate(draft.startDate)}
          />
        </FormDrawer>
        {startTime ? (
          <FormDrawer open={openPicker === "startTime"}>
            <FormDatePicker
              mode="time"
              onChange={(date) => moveStart({ time: dateToPlainTime(date) })}
              value={plainTimeToDate(startTime)}
            />
          </FormDrawer>
        ) : null}
      </FormRow>
      <FormRow
        label="Ends"
        trailing={
          <>
            <FormChip
              accessibilityLabel={`End date, ${formatDayLabel(draft.endDate, today)}`}
              active={openPicker === "endDate"}
              onPress={() => togglePicker("endDate")}
            >
              {formatDayLabel(draft.endDate, today)}
            </FormChip>
            {endTime ? (
              <FormChip
                accessibilityLabel={`End time, ${formatPlainTime(endTime)}`}
                active={openPicker === "endTime"}
                onPress={() => togglePicker("endTime")}
              >
                {formatPlainTime(endTime)}
              </FormChip>
            ) : null}
          </>
        }
      >
        {/* Neither picker offers an end before the start. */}
        <FormDrawer open={openPicker === "endDate"}>
          <FormDatePicker
            minimumDate={plainDateToDate(draft.startDate)}
            mode="date"
            onChange={(date) =>
              updateDraft((current) => ({
                ...current,
                endDate: dateToPlainDate(date),
              }))
            }
            value={plainDateToDate(draft.endDate)}
          />
        </FormDrawer>
        {endTime ? (
          <FormDrawer open={openPicker === "endTime"}>
            <FormDatePicker
              minimumDate={
                startTime && draft.endDate.equals(draft.startDate)
                  ? plainTimeToDate(startTime)
                  : undefined
              }
              mode="time"
              onChange={(date) =>
                updateDraft((current) => ({
                  ...current,
                  endTime: dateToPlainTime(date),
                }))
              }
              value={plainTimeToDate(endTime)}
            />
          </FormDrawer>
        ) : null}
      </FormRow>
    </>
  );
}
