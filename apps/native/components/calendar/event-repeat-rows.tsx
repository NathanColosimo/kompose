import {
  describeEventRecurrence,
  monthlyDayOptions,
} from "@kompose/state/event-recurrence-words";
import type { EventRecurrenceFrequency } from "@kompose/state/google-event-recurrence";
import {
  GOOGLE_EVENT_WEEKDAYS,
  pickRecurrenceFrequency,
  recurrenceEndDay,
  recurrenceUntilValue,
  untilDefaultDay,
  weekdayCodeOf,
  weekOrdered,
} from "@kompose/state/google-event-recurrence";
import type { Temporal } from "temporal-polyfill";
import { DayPicker } from "@/components/form/day-picker";
import {
  animateFormLayout,
  FormChip,
  FormDrawer,
  FormMenu,
  FormRow,
  FormStepper,
  FormWeekdays,
  FormWheel,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import type { EventRepeat } from "@/hooks/use-event-editor";
import { useIsWorkspace } from "@/lib/layout";
import { formatDayLabel } from "@/lib/time-format";

const FREQUENCY_OPTIONS: readonly {
  label: string;
  value: EventRecurrenceFrequency;
}[] = [
  { label: "Never", value: "none" },
  { label: "Daily", value: "DAILY" },
  { label: "Weekly", value: "WEEKLY" },
  { label: "Monthly", value: "MONTHLY" },
  { label: "Yearly", value: "YEARLY" },
];

/** A rule the editor can't shape (hourly, say): shown, and kept as it is. */
const CUSTOM_OPTION = { label: "Custom", value: "custom" } as const;

const UNITS = {
  DAILY: ["day", "days"],
  MONTHLY: ["month", "months"],
  WEEKLY: ["week", "weeks"],
  YEARLY: ["year", "years"],
} as const;

const END_OPTIONS = [
  { label: "Never", value: "none" },
  { label: "On a date", value: "until" },
  { label: "After a number of times", value: "count" },
] as const;

/** The Ends chip's text once an end is chosen; the menu spells them out. */
const END_LABELS = { count: "After", until: "On" } as const;

/** Monday to Friday: the Weekdays shortcut's days. */
const WORKWEEK = GOOGLE_EVENT_WEEKDAYS.slice(0, 5).map(
  (weekday) => weekday.value
);

/** How many times a repeat can end after, as in Google Calendar: 1 to 730. */
const COUNT_OPTIONS = Array.from({ length: 730 }, (_, index) => ({
  label: String(index + 1),
  value: String(index + 1),
}));

/**
 * Monday to Friday in one tap, as Google's "Every weekday", and marked
 * while those are the days. Beside "On" in the workspace's wider rows,
 * "Weekdays" read as the days chosen, though only Monday was, and "Select
 * Weekdays" as a second control for the days under it; the phone's label
 * stays as it is.
 */
function WeekdaysChip({
  active,
  onPress,
}: {
  active: boolean;
  onPress: () => void;
}) {
  return (
    <FormChip active={active} onPress={onPress}>
      {useIsWorkspace() ? "Every Weekday" : "Weekdays"}
    </FormChip>
  );
}

/** A line under a row, in the quieter text. */
function Caption({ children }: { children: string }) {
  return (
    <Text className="text-muted-foreground px-4 pb-3 text-sm">{children}</Text>
  );
}

interface RepeatRowsProps {
  /** An all-day series ends on a date; a timed one after that day. */
  allDay: boolean;
  /**
   * The day an end date defaults from and can't be before: the event's own
   * (an occurrence's, not its series' first, which can be years back).
   */
  endFrom: Temporal.PlainDate;
  /** Which of this section's two pickers is open, if either. */
  openPicker: "count" | "until" | null;
  repeat: EventRepeat;
  today: Temporal.PlainDate;
  togglePicker: (picker: "count" | "until") => void;
}

/** When the repeat stops: never, on a date, or after a number of times. */
function RepeatEndsRow({
  allDay,
  endFrom,
  openPicker,
  repeat,
  today,
  togglePicker,
}: RepeatRowsProps) {
  const { timeZone } = repeat;
  const { end } = repeat.pattern;
  const untilDay =
    end.type === "until" ? recurrenceEndDay(end.date, timeZone) : null;
  const setUntil = (day: Temporal.PlainDate) =>
    repeat.update({
      end: {
        date: recurrenceUntilValue(day, allDay, timeZone),
        type: "until",
      },
    });

  // Under the event's own "Ends", the workspace's inspector names it as
  // Apple's Calendar does.
  const label = useIsWorkspace() ? "End Repeat" : "Ends";
  return (
    <FormRow
      label={label}
      trailing={
        <>
          <FormMenu
            accessibilityLabel="Repeat ends"
            label={end.type === "none" ? undefined : END_LABELS[end.type]}
            onChange={(type) => {
              if (type === end.type) {
                return;
              }
              if (type === "none") {
                repeat.update({ end: { type } });
              } else if (type === "count") {
                repeat.update({ end: { count: 10, type } });
              } else {
                // Three months on from this event (or today).
                setUntil(untilDefaultDay(endFrom, timeZone));
              }
            }}
            options={END_OPTIONS}
            value={end.type}
          />
          {untilDay ? (
            <FormChip
              accessibilityLabel="Repeat until"
              active={openPicker === "until"}
              onPress={() => togglePicker("until")}
            >
              {formatDayLabel(untilDay, today)}
            </FormChip>
          ) : null}
          {end.type === "count" ? (
            <FormChip
              accessibilityLabel="Number of times"
              active={openPicker === "count"}
              onPress={() => togglePicker("count")}
            >
              {end.count === 1 ? "1 time" : `${end.count} times`}
            </FormChip>
          ) : null}
        </>
      }
    >
      {untilDay ? (
        <FormDrawer open={openPicker === "until"}>
          <DayPicker
            minimum={endFrom}
            onChange={setUntil}
            today={today}
            value={untilDay}
          />
        </FormDrawer>
      ) : null}
      {end.type === "count" ? (
        <FormDrawer open={openPicker === "count"}>
          <FormWheel
            onChange={(count) =>
              repeat.update({ end: { count: Number(count), type: "count" } })
            }
            options={COUNT_OPTIONS}
            value={String(end.count)}
          />
        </FormDrawer>
      ) : null}
    </FormRow>
  );
}

/**
 * The Repeat row and, once the event repeats, the rows that shape the
 * pattern. They sit in the schedule section, so they render as a fragment.
 */
export function EventRepeatRows({
  allDay,
  endFrom,
  openPicker,
  repeat,
  today,
  togglePicker,
}: RepeatRowsProps) {
  const { pattern, timeZone } = repeat;
  const said = describeEventRecurrence({
    rules: repeat.shown.rules,
    start: repeat.day,
    timeZone,
  });

  // An occurrence's repeat is its series', which loads after the page
  // opens. Until it has (or when it couldn't), the repeat can't be edited:
  // a change would be made to a rule that may be old.
  if (repeat.unavailable) {
    return (
      <FormRow
        label="Repeat"
        trailing={
          repeat.failed ? (
            <FormChip
              accessibilityLabel="Load the repeat again"
              onPress={repeat.retry}
            >
              Try again
            </FormChip>
          ) : (
            <FormChip muted>Loading…</FormChip>
          )
        }
      >
        {said ? <Caption>{said}</Caption> : null}
        {repeat.failed ? (
          <Caption>
            {said ? "The repeat didn't refresh." : "The repeat didn't load."}
          </Caption>
        ) : null}
      </FormRow>
    );
  }

  const { freq } = pattern;
  const repeatRow = (
    <FormRow
      label="Repeat"
      trailing={
        <FormMenu
          accessibilityLabel="Repeat"
          onChange={(next) => {
            if (next === freq) {
              return;
            }
            animateFormLayout();
            if (next === "none") {
              repeat.setRule(null);
            } else {
              // Weekly with no days picked repeats on the start's weekday,
              // so moving the start moves the series with it.
              repeat.update(pickRecurrenceFrequency(pattern, next));
            }
          }}
          options={
            freq === "custom"
              ? [...FREQUENCY_OPTIONS, CUSTOM_OPTION]
              : FREQUENCY_OPTIONS
          }
          value={freq}
        />
      }
    >
      {freq === "custom" && said ? <Caption>{said}</Caption> : null}
    </FormRow>
  );
  if (freq === "none" || freq === "custom") {
    return repeatRow;
  }

  // With no days picked, a weekly series repeats on the start's weekday.
  const weekdays =
    pattern.byDay.length > 0 ? pattern.byDay : [weekdayCodeOf(repeat.day)];
  const weekdaysOnly = weekOrdered(weekdays).join() === WORKWEEK.join();
  const monthlyOptions = monthlyDayOptions(pattern, repeat.rule, repeat.day);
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
              onChange={(interval) => repeat.update({ interval })}
              value={pattern.interval}
            />
            <Text className="min-w-14 text-[15px]">
              {UNITS[freq][pattern.interval === 1 ? 0 : 1]}
            </Text>
          </>
        }
      />
      {freq === "WEEKLY" ? (
        <FormRow
          label="On"
          trailing={
            <WeekdaysChip
              active={weekdaysOnly}
              onPress={() => repeat.update({ byDay: WORKWEEK })}
            />
          }
        >
          <FormWeekdays
            onToggle={(day) =>
              repeat.update({
                byDay: weekdays.includes(day)
                  ? weekdays.filter((value) => value !== day)
                  : weekOrdered([...weekdays, day]),
              })
            }
            selected={weekdays}
          />
        </FormRow>
      ) : null}
      {freq === "MONTHLY" ? (
        <FormRow
          label="On"
          trailing={
            <FormMenu
              accessibilityLabel="Day of the month"
              onChange={(label) => {
                const picked = monthlyOptions.find(
                  (option) => option.label === label
                );
                if (picked && !picked.selected) {
                  repeat.update({
                    byDay: picked.byDay,
                    monthDays: picked.monthDays,
                  });
                }
              }}
              options={monthlyOptions.map((option) => ({
                label: option.label,
                value: option.label,
              }))}
              value={
                monthlyOptions.find((option) => option.selected)?.label ?? ""
              }
            />
          }
        />
      ) : null}
      <RepeatEndsRow
        allDay={allDay}
        endFrom={endFrom}
        openPicker={openPicker}
        repeat={repeat}
        today={today}
        togglePicker={togglePicker}
      />
    </>
  );
}
