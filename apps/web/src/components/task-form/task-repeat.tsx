import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  parseGoogleEventRecurrenceRule,
  recurrenceEndDay,
  weekdayCodeOf,
} from "@kompose/state/google-event-recurrence";
import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  buildTaskRecurrence,
  getTaskRecurrenceDisplayText,
  TASK_RECURRENCE_DAYS,
  taskRecurrenceRule,
} from "@kompose/state/task-recurrence";
import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";
import { RecurrenceEditor } from "@/components/recurrence-editor";

/** "Every week on Mon", to press for the box that events have too. */
export function TaskRepeat({
  isSet,
  onChange,
  values: { recurrence, startDate },
  ...props
}: Pick<ComponentProps<typeof RecurrenceEditor>, "isOpen" | "onOpenChange"> & {
  isSet: boolean;
  onChange: (changed: Partial<TaskFormValues>) => void;
  values: TaskFormValues;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const start = startDate ?? today;
  const rule = recurrence ? taskRecurrenceRule(recurrence) : undefined;
  const pattern = parseGoogleEventRecurrenceRule(rule);
  const monthDay = Number(pattern.monthDays[0] ?? start.day);

  return (
    <RecurrenceEditor
      {...props}
      allDay
      // A task can't repeat on "the 3rd Thu".
      monthlyOptions={[...new Set([monthDay, start.day])].map((day) => ({
        byDay: [],
        label: `Day ${day}`,
        monthDays: [String(day)],
        selected: day === monthDay,
      }))}
      onChange={({ byDay, end, freq, interval, monthDays }) => {
        if (freq === "none" || freq === "custom") {
          onChange({ recurrence: null });
          return;
        }
        const days = byDay.length > 0 ? byDay : [weekdayCodeOf(start)];
        onChange({
          recurrence: buildTaskRecurrence({
            byDay: TASK_RECURRENCE_DAYS.map(({ value }) => value).filter(
              (day) => days.includes(day)
            ),
            byMonthDay: Number(monthDays[0] ?? start.day),
            count: end.type === "count" ? end.count : 1,
            endType: end.type === "none" ? "never" : end.type,
            freq,
            interval,
            until:
              end.type === "until"
                ? recurrenceEndDay(end.date, timeZone)
                : null,
          }),
          // It needs a day to count from, as on the phone.
          ...(!startDate && { startDate: today }),
        });
      }}
      pattern={pattern}
      start={start}
      timeZone={timeZone}
      words={
        isSet && recurrence ? getTaskRecurrenceDisplayText(recurrence) : null
      }
    />
  );
}
