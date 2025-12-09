import type {
  TaskRecurrenceDayCode,
  TaskRecurrenceEditorState,
  TaskRecurrenceEndType,
  TaskRecurrenceFrequency,
} from "@kompose/state/task-recurrence";
import {
  buildTaskRecurrence,
  getTaskRecurrenceDisplayText,
  getTaskRecurrenceEditorState,
  getTaskRecurrenceIntervalLabel,
  TASK_RECURRENCE_DAYS,
  toggleTaskRecurrenceDay,
} from "@kompose/state/task-recurrence";
import { Pressable } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { DayPicker } from "@/components/form/day-picker";
import {
  FormChip,
  FormDrawer,
  FormItem,
  FormMenu,
  FormRow,
  FormStepper,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import type { TaskDraft } from "@/hooks/use-task-editor";
import { formatDayLabel } from "@/lib/time-format";
import { cn } from "@/lib/utils";

const DAY_NAMES: Record<TaskRecurrenceDayCode, string> = {
  FR: "Friday",
  MO: "Monday",
  SA: "Saturday",
  SU: "Sunday",
  TH: "Thursday",
  TU: "Tuesday",
  WE: "Wednesday",
};

const FREQUENCY_OPTIONS = [
  { label: "Never", value: "NONE" },
  { label: "Daily", value: "DAILY" },
  { label: "Weekly", value: "WEEKLY" },
  { label: "Monthly", value: "MONTHLY" },
  { label: "Yearly", value: "YEARLY" },
] as const satisfies readonly {
  label: string;
  value: TaskRecurrenceFrequency | "NONE";
}[];

const END_OPTIONS = [
  { label: "Never", value: "never" },
  { label: "On a date", value: "until" },
  { label: "After a number of times", value: "count" },
] as const satisfies readonly { label: string; value: TaskRecurrenceEndType }[];

/**
 * The Repeat row and, once the task repeats, the rows that shape the
 * pattern. They sit in the schedule section, so they render as a fragment.
 */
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
  // The task's start, or today, which is the start a repeat gives a task
  // that has none: the day a new repeat falls on, and the earliest it can
  // end.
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
              ? getTaskRecurrenceDisplayText(draft.recurrence)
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
        <FormItem className="min-h-[52px] flex-row items-center justify-between px-3 py-2">
          {TASK_RECURRENCE_DAYS.map((day) => {
            const selected = state.byDay.includes(day.value);
            return (
              <Pressable
                // "T" and "S" each stand for two days.
                accessibilityLabel={DAY_NAMES[day.value]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={cn(
                  "size-10 items-center justify-center rounded-full active:opacity-60",
                  selected ? "bg-foreground" : "bg-secondary"
                )}
                hitSlop={2}
                key={day.value}
                onPress={() =>
                  update({
                    byDay: toggleTaskRecurrenceDay(state.byDay, day.value),
                  })
                }
              >
                <Text
                  className={cn("text-[15px]", selected && "text-background")}
                >
                  {day.shortLabel}
                </Text>
              </Pressable>
            );
          })}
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
            {state.endType === "until" && state.until ? (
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
        {state.endType === "until" && state.until ? (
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

/** The Ends chip's text once an end is chosen; the menu spells them out. */
const END_LABELS = { count: "After", until: "On" } as const;
