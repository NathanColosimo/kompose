import { formatDayLabel, moveEventStart } from "@kompose/state/temporal-utils";
import { Switch } from "react-native";
import type { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventPicker,
} from "@/components/calendar/calendar-editor-types";
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
} from "@/components/calendar/event-times";
import { DayPicker } from "@/components/form/day-picker";
import {
  animateFormLayout,
  FormChip,
  FormDrawer,
  FormRow,
  FormTimePicker,
} from "@/components/form/form";
import { useColor } from "@/hooks/use-color";
import type { UpdateEventDraft } from "@/hooks/use-event-editor";
import { formatPlainTime } from "@/lib/time-format";

export function EventTimeRows({
  draft,
  openPicker,
  today,
  togglePicker,
  updateDraft,
}: {
  draft: EventDraft;
  openPicker: EventPicker | null;
  today: Temporal.PlainDate;
  togglePicker: (picker: EventPicker) => void;
  updateDraft: UpdateEventDraft;
}) {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");
  const startTime = draft.allDay ? null : draft.startTime;
  const endTime = draft.allDay ? null : draft.endTime;

  // Moving the start keeps the event's length.
  function moveStart(
    next: { date: Temporal.PlainDate } | { time: Temporal.PlainTime }
  ) {
    const move = (current: EventDraft) => {
      const moved = moveEventStart(current, next);
      return {
        ...current,
        endDate: moved.endDate,
        endTime: moved.endTime,
        startDate: moved.startDate,
        startTime: moved.startTime,
      };
    };
    updateDraft(move, (fields) =>
      "date" in next
        ? fields.startDate?.equals(next.date)
        : fields.startTime?.equals(next.time)
    );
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
          <DayPicker
            onChange={(date) => moveStart({ date })}
            today={today}
            value={draft.startDate}
          />
        </FormDrawer>
        {startTime ? (
          <FormDrawer open={openPicker === "startTime"}>
            <FormTimePicker
              onChange={(time) => moveStart({ time })}
              value={startTime}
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
        <FormDrawer open={openPicker === "endDate"}>
          <DayPicker
            minimum={draft.startDate}
            onChange={(endDate) =>
              updateDraft(
                (current) => ({ ...current, endDate }),
                (fields) => fields.endDate?.equals(endDate)
              )
            }
            today={today}
            value={draft.endDate}
          />
        </FormDrawer>
        {endTime ? (
          <FormDrawer open={openPicker === "endTime"}>
            <FormTimePicker
              minimum={
                startTime && draft.endDate.equals(draft.startDate)
                  ? startTime
                  : undefined
              }
              onChange={(time) =>
                updateDraft(
                  (current) => ({ ...current, endTime: time }),
                  (fields) => fields.endTime?.equals(time)
                )
              }
              value={endTime}
            />
          </FormDrawer>
        ) : null}
      </FormRow>
    </>
  );
}
