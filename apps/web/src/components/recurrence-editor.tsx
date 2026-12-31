import { monthlyDayOptions } from "@kompose/state/event-recurrence-words";
import type {
  EventRecurrencePattern,
  EventRecurrenceFrequency as Frequency,
} from "@kompose/state/google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  DEFAULT_OCCURRENCES,
  GOOGLE_EVENT_WEEKDAYS,
  MAX_OCCURRENCES,
  MAX_REPEAT_INTERVAL,
  parseGoogleEventRecurrenceRule,
  pickRecurrenceFrequency,
  recurrenceEndDay,
  recurrenceUntilValue,
  untilDefaultDay,
  WORKWEEK,
  weeklySelection,
} from "@kompose/state/google-event-recurrence";
import { recurrenceIntervalUnit } from "@kompose/state/recurrence-interval";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

/**
 * A whole number typed freely: the draft can be empty or half-typed while
 * the field has focus; only a valid number is passed on, and leaving the
 * field shows the last one.
 */
function CountField({
  label,
  max,
  onValue,
  value,
}: {
  label: string;
  max: number;
  onValue: (value: number) => void;
  value: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      aria-label={label}
      className="h-8 w-14 px-2 text-center text-xs"
      inputMode="numeric"
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const next = e.target.value.replace(NON_DIGITS, "");
        setDraft(next);
        const parsed = Number.parseInt(next, 10);
        if (parsed >= 1 && parsed <= max) {
          onValue(parsed);
        }
      }}
      value={draft ?? String(value)}
    />
  );
}

const NON_DIGITS = /\D/gu;

export function RecurrenceEditor({
  allDay,
  recurrenceRule,
  onChange,
  start,
  timeZone,
}: {
  /** An all-day series ends on a date; a timed one after that day. */
  allDay: boolean;
  recurrenceRule?: string;
  onChange: (rule: string | null) => void;
  /**
   * The occurrence's day sets the repeat defaults and earliest end.
   * The series' first day can be years earlier.
   */
  start: Temporal.PlainDate;
  /** The series' zone, where its end day is counted. */
  timeZone: string;
}) {
  const pattern = parseGoogleEventRecurrenceRule(recurrenceRule);
  const emit = (next: EventRecurrencePattern) => {
    const nextRule = buildGoogleEventRecurrenceRule(next, recurrenceRule);
    if (nextRule !== (recurrenceRule ?? null)) {
      onChange(nextRule);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs">
        <Select
          onValueChange={(v) =>
            emit(pickRecurrenceFrequency(pattern, v as Frequency))
          }
          value={pattern.freq}
        >
          <SelectTrigger aria-label="Repeat" className="h-8 w-[110px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pattern.freq === "custom" ? (
              <SelectItem disabled value="custom">
                Custom
              </SelectItem>
            ) : null}
            <SelectItem value="none">None</SelectItem>
            <SelectItem value="DAILY">Daily</SelectItem>
            <SelectItem value="WEEKLY">Weekly</SelectItem>
            <SelectItem value="MONTHLY">Monthly</SelectItem>
            <SelectItem value="YEARLY">Yearly</SelectItem>
          </SelectContent>
        </Select>
        {pattern.freq === "none" || pattern.freq === "custom" ? null : (
          <>
            <span className="text-muted-foreground">every</span>
            <CountField
              label="Repeat every"
              max={MAX_REPEAT_INTERVAL}
              onValue={(interval) => emit({ ...pattern, interval })}
              value={pattern.interval}
            />
            <span className="text-muted-foreground">
              {recurrenceIntervalUnit(pattern.freq, pattern.interval)}
            </span>
          </>
        )}
      </div>

      <RepeatDays
        emit={emit}
        pattern={pattern}
        rule={recurrenceRule}
        start={start}
      />
      {pattern.freq === "none" || pattern.freq === "custom" ? null : (
        <RepeatEnds
          allDay={allDay}
          emit={emit}
          pattern={pattern}
          start={start}
          timeZone={timeZone}
        />
      )}
    </div>
  );
}

interface RepeatPartProps {
  emit: (next: EventRecurrencePattern) => void;
  pattern: EventRecurrencePattern;
  start: Temporal.PlainDate;
}

function RepeatDays({
  emit,
  pattern,
  rule,
  start,
}: RepeatPartProps & { rule: string | undefined }) {
  const { days, toggle } = weeklySelection(pattern.byDay, start);
  return (
    <>
      {pattern.freq === "WEEKLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On days</span>
          <div className="flex flex-wrap gap-1">
            {GOOGLE_EVENT_WEEKDAYS.map((day) => {
              const active = days.includes(day.value);
              return (
                <Button
                  aria-label={day.label}
                  aria-pressed={active}
                  className={cn(
                    "size-8 rounded-full p-0 text-xs",
                    active &&
                      "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                  )}
                  key={day.value}
                  onClick={() => emit({ ...pattern, byDay: toggle(day.value) })}
                  size="icon"
                  type="button"
                  variant={active ? "default" : "outline"}
                >
                  {day.label.slice(0, 2)}
                </Button>
              );
            })}
            {/* Every weekday in one click, as Google Calendar offers. */}
            <Button
              className="ml-auto h-8 rounded-full px-2.5 text-xs"
              onClick={() => emit({ ...pattern, byDay: WORKWEEK })}
              type="button"
              variant="outline"
            >
              Mon–Fri
            </Button>
          </div>
        </div>
      )}

      {pattern.freq === "MONTHLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On</span>
          <div className="grid grid-cols-2 gap-1.5">
            {monthlyDayOptions(pattern, rule, start).map((option) => (
              <Button
                aria-pressed={option.selected}
                className="h-8 text-xs"
                key={`${option.byDay}|${option.monthDays}`}
                onClick={() =>
                  emit({
                    ...pattern,
                    byDay: option.byDay,
                    monthDays: option.monthDays,
                  })
                }
                size="sm"
                type="button"
                variant={option.selected ? "default" : "outline"}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function RepeatEnds({
  allDay,
  emit,
  pattern,
  start,
  timeZone,
}: RepeatPartProps & { allDay: boolean; timeZone: string }) {
  // Its days open at once when an end date is chosen here.
  const [picksDay, setPicksDay] = useState(false);
  const until = (day: Temporal.PlainDate) => ({
    date: recurrenceUntilValue(day, allDay, timeZone),
    type: "until" as const,
  });
  const ends: { end: EventRecurrencePattern["end"]; label: string }[] = [
    { end: { type: "none" }, label: "Never" },
    { end: until(untilDefaultDay(start, timeZone)), label: "On date" },
    { end: { count: DEFAULT_OCCURRENCES, type: "count" }, label: "After" },
  ];
  const untilDay =
    pattern.end.type === "until"
      ? recurrenceEndDay(pattern.end.date, timeZone)
      : null;
  return (
    <div className="space-y-2">
      <span className="text-muted-foreground text-xs">Ends</span>
      {/* Same order as on the phone. */}
      <div className="grid grid-cols-3 gap-1.5">
        {ends.map(({ end, label }) => (
          <Button
            aria-pressed={pattern.end.type === end.type}
            className="h-8 text-xs"
            key={label}
            onClick={() => {
              if (end.type !== pattern.end.type) {
                setPicksDay(true);
                emit({ ...pattern, end });
              }
            }}
            size="sm"
            type="button"
            variant={pattern.end.type === end.type ? "default" : "outline"}
          >
            {label}
          </Button>
        ))}
      </div>

      {pattern.end.type === "until" ? (
        <DatePicker
          defaultOpen={picksDay}
          isDisabled={(day) => Temporal.PlainDate.compare(day, start) < 0}
          onChange={(day) => day && emit({ ...pattern, end: until(day) })}
          value={untilDay}
        >
          <Button
            className="h-8 gap-1.5 px-2 text-xs"
            type="button"
            variant="outline"
          >
            <CalendarDays className="size-3.5" />
            {untilDay
              ? formatPlainDate(untilDay, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })
              : "Pick a date"}
          </Button>
        </DatePicker>
      ) : null}

      {pattern.end.type === "count" ? (
        <div className="flex items-center gap-2 text-xs">
          <CountField
            label="Occurrences"
            max={MAX_OCCURRENCES}
            onValue={(count) =>
              emit({ ...pattern, end: { count, type: "count" } })
            }
            value={pattern.end.count}
          />
          <span className="text-muted-foreground">
            {pattern.end.count === 1 ? "time" : "times"}
          </span>
        </div>
      ) : null}
    </div>
  );
}
