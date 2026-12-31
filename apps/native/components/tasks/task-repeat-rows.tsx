import type {
  TaskRecurrenceEditorState,
  TaskRecurrenceEndType,
  TaskRecurrenceFrequency,
} from "@kompose/state/task-recurrence";
import {
  buildTaskRecurrence,
  getTaskRecurrenceDisplayText,
  getTaskRecurrenceEditorState,
  getTaskRecurrenceIntervalLabel,
  toggleTaskRecurrenceDay,
} from "@kompose/state/task-recurrence";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import type { Temporal } from "temporal-polyfill";
import { DayPicker } from "@/components/form/day-picker";
import {
  FormChip,
  FormDrawer,
  FormItem,
  FormMenu,
  FormRow,
  FormStepper,
  FormWeekdays,
} from "@/components/form/form";
import {
  END_LABELS,
  REPEAT_ENDS,
  REPEAT_FREQUENCIES,
} from "@/components/form/repeat-options";
import { Text } from "@/components/ui/text";
import type { TaskDraft } from "@/hooks/use-task-editor";

const FREQUENCY_OPTIONS = [
  { label: "Never", value: "NONE" },
  ...REPEAT_FREQUENCIES,
] as const satisfies readonly {
  label: string;
  value: TaskRecurrenceFrequency | "NONE";
}[];

const END_OPTIONS = [
  { label: "Never", value: "never" },
  ...REPEAT_ENDS,
] as const satisfies readonly { label: string; value: TaskRecurrenceEndType }[];

export function TaskRepeatRows({
  draft,
  isUntilOpen,
  onToggleUntil,
  today,
  updateDraft,
}: {
  draft: TaskDraft;
  isUntilOpen: boolean;
  onToggleUntil: () => void;
  today: Temporal.PlainDate;
  updateDraft: (updater: (previous: TaskDraft) => TaskDraft) => void;
}) {
  // Today is the start a repeat gives a task that has none.
  const start = draft.startDate ?? today;
  const state = getTaskRecurrenceEditorState(draft.recurrence, start);

  function update(patch: Partial<TaskRecurrenceEditorState>) {
    updateDraft((current) => ({
      ...current,
      recurrence: buildTaskRecurrence({ ...state, ...patch }),
      // A repeat needs a start to count from.
      startDate: current.startDate ?? today,
    }));
  }

  const repeatRow = (
    <FormRow
      label="Repeat"
      trailing={
        <FormMenu
          accessibilityLabel="Repeat"
          label={
            draft.recurrence
              ? // The row "Ends" says until when.
                getTaskRecurrenceDisplayText(
                  buildTaskRecurrence({ ...state, endType: "never" })
                )
              : undefined
          }
          onChange={(freq) => {
            if (freq === "NONE") {
              updateDraft((current) => ({ ...current, recurrence: null }));
            } else {
              update({ freq });
            }
          }}
          options={FREQUENCY_OPTIONS}
          value={draft.recurrence?.freq ?? "NONE"}
        />
      }
    />
  );
  if (!draft.recurrence) {
    return repeatRow;
  }

  return (
    <>
      {repeatRow}
      <FormRow
        label="Every"
        trailing={
          <>
            <FormStepper
              accessibilityLabel="Repeat every"
              max={99}
              onChange={(interval) => update({ interval })}
              value={state.interval}
            />
            <Text className="min-w-14 text-[15px]">
              {getTaskRecurrenceIntervalLabel(state.freq, state.interval)}
            </Text>
          </>
        }
      />
      {state.freq === "WEEKLY" ? (
        <FormItem>
          <FormWeekdays
            onToggle={(day) =>
              update({ byDay: toggleTaskRecurrenceDay(state.byDay, day) })
            }
            selected={state.byDay}
          />
        </FormItem>
      ) : null}
      {state.freq === "MONTHLY" ? (
        <FormRow
          label="On day"
          trailing={
            <FormStepper
              accessibilityLabel="Day of month"
              max={31}
              onChange={(byMonthDay) => update({ byMonthDay })}
              value={state.byMonthDay}
            />
          }
        />
      ) : null}
      <FormRow
        label="Ends"
        trailing={
          <>
            <FormMenu
              accessibilityLabel="Repeat ends"
              label={
                state.endType === "never"
                  ? undefined
                  : END_LABELS[state.endType]
              }
              onChange={(endType) =>
                update({
                  endType,
                  until: endType === "until" ? (state.until ?? start) : null,
                })
              }
              options={END_OPTIONS}
              value={state.endType}
            />
            {state.until ? (
              <FormChip
                accessibilityLabel="Repeat until"
                active={isUntilOpen}
                onPress={onToggleUntil}
              >
                {formatDayLabel(state.until, today)}
              </FormChip>
            ) : null}
            {state.endType === "count" ? (
              <FormStepper
                accessibilityLabel="Number of times"
                max={999}
                onChange={(count) => update({ count })}
                value={state.count}
              />
            ) : null}
          </>
        }
      >
        {state.until ? (
          <FormDrawer open={isUntilOpen}>
            <DayPicker
              minimum={start}
              onChange={(until) => update({ until })}
              today={today}
              value={state.until}
            />
          </FormDrawer>
        ) : null}
      </FormRow>
    </>
  );
}
