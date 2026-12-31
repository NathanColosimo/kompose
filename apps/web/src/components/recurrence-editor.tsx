import type { monthlyDayOptions } from "@kompose/state/event-recurrence-words";
import type { EventRecurrencePattern } from "@kompose/state/google-event-recurrence";
import {
  DEFAULT_OCCURRENCES,
  GOOGLE_EVENT_WEEKDAYS,
  MAX_OCCURRENCES,
  MAX_REPEAT_INTERVAL,
  pickRecurrenceFrequency,
  recurrenceEndDay,
  recurrenceUntilValue,
  untilDefaultDay,
  WORKWEEK,
  weeklySelection,
} from "@kompose/state/google-event-recurrence";
import { recurrenceIntervalUnit } from "@kompose/state/recurrence-interval";
import type { ComponentProps } from "react";
import { useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { EditorValue } from "@/components/editor-line";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

const FREQUENCIES = [
  { label: "None", value: "none" },
  { label: "Daily", value: "DAILY" },
  { label: "Weekly", value: "WEEKLY" },
  { label: "Monthly", value: "MONTHLY" },
  { label: "Yearly", value: "YEARLY" },
] as const;

/** A whole number from 1 to `max`. Emptied to type another, it keeps the last. */
function CountField({
  autoFocus,
  label,
  max,
  onValue,
  value,
}: {
  autoFocus?: boolean;
  label: string;
  max: number;
  onValue: (value: number) => void;
  value: number;
}) {
  const [isEmpty, setIsEmpty] = useState(false);
  return (
    <Input
      aria-label={label}
      autoFocus={autoFocus}
      className="w-14 text-center"
      inputMode="numeric"
      onBlur={() => setIsEmpty(false)}
      onChange={(e) => {
        const typed = e.target.value.replace(NON_DIGITS, "");
        setIsEmpty(!typed);
        if (typed) {
          onValue(Math.min(max, Math.max(1, Number(typed))));
        }
      }}
      onFocus={(e) => e.target.select()}
      value={isEmpty ? "" : value}
    />
  );
}

const NON_DIGITS = /\D/gu;

/** How an event or a task repeats, to press for the box that changes it. */
export function RecurrenceEditor({
  allDay,
  disabled,
  isOpen,
  monthlyOptions,
  onChange,
  onOpenChange,
  pattern,
  start,
  timeZone,
  words,
}: {
  /** An all-day series ends on a date; a timed one after that day. */
  allDay: boolean;
  disabled?: boolean;
  isOpen: boolean;
  /** Which day of the month it can be on. */
  monthlyOptions: ReturnType<typeof monthlyDayOptions>;
  onChange: (next: EventRecurrencePattern) => void;
  onOpenChange: (opens: boolean) => void;
  pattern: EventRecurrencePattern;
  /**
   * The occurrence's day sets the repeat defaults and earliest end.
   * The series' first day can be years earlier.
   */
  start: Temporal.PlainDate;
  /** The series' zone, where its end day is counted. */
  timeZone: string;
  /** Without any, the button says "Repeat". */
  words: string | null;
}) {
  const { days, toggle } = weeklySelection(pattern.byDay, start);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // One side of the editor has the room for it.
  const isBeside = window.innerWidth >= 1152;
  return (
    <Popover onOpenChange={onOpenChange} open={isOpen}>
      <PopoverAnchor
        virtualRef={{
          current: {
            getBoundingClientRect: () => {
              const button = buttonRef.current;
              if (!button) {
                return new DOMRect();
              }
              const { height, y } = button.getBoundingClientRect();
              const { width, x } = (
                (isBeside && button.closest("[data-editor]")) ||
                button
              ).getBoundingClientRect();
              // With room below for its tallest (206 px), it stays where it
              // is as the choices in it change.
              const top = Math.min(y, window.innerHeight - 246);
              return new DOMRect(x, top, width, height);
            },
          },
        }}
      />
      <PopoverTrigger asChild>
        <EditorValue
          className={cn(
            !words && "text-muted-foreground",
            disabled && "opacity-50"
          )}
          disabled={disabled}
          ref={buttonRef}
        >
          {words || "Repeat"}
        </EditorValue>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[360px] max-w-[calc(100vw-16px)] gap-3"
        collisionPadding={8}
        side={isBeside ? "right" : "bottom"}
        sideOffset={isBeside ? 8 : 4}
      >
        <div className="flex items-center gap-2 text-xs">
          <Select
            onValueChange={(value) => {
              const picked = FREQUENCIES.find((known) => known.value === value);
              if (picked) {
                onChange(pickRecurrenceFrequency(pattern, picked.value));
              }
            }}
            value={pattern.freq}
          >
            <SelectTrigger aria-label="Repeat" className="w-[110px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pattern.freq === "custom" ? (
                <SelectItem disabled value="custom">
                  Custom
                </SelectItem>
              ) : null}
              {FREQUENCIES.map(({ label, value }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {pattern.freq === "none" || pattern.freq === "custom" ? null : (
            <>
              <span className="text-muted-foreground">every</span>
              <CountField
                label="Repeat every"
                max={MAX_REPEAT_INTERVAL}
                onValue={(interval) => onChange({ ...pattern, interval })}
                value={pattern.interval}
              />
              <span className="text-muted-foreground">
                {recurrenceIntervalUnit(pattern.freq, pattern.interval)}
              </span>
            </>
          )}
        </div>

        {/* Before the days, which only some repeats have: it stays in its place. */}
        {pattern.freq === "none" || pattern.freq === "custom" ? null : (
          <RepeatEnds
            allDay={allDay}
            onChange={onChange}
            pattern={pattern}
            start={start}
            timeZone={timeZone}
          />
        )}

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
                    onClick={() =>
                      onChange({ ...pattern, byDay: toggle(day.value) })
                    }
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
                onClick={() => onChange({ ...pattern, byDay: WORKWEEK })}
                type="button"
                variant="outline"
              >
                Mon–Fri
              </Button>
            </div>
          </div>
        )}

        {/* With one day to choose, there's no choice. */}
        {pattern.freq === "MONTHLY" && monthlyOptions.length > 1 ? (
          <div className="space-y-2">
            <span className="text-muted-foreground text-xs">On</span>
            <div className="grid grid-cols-2 gap-1.5">
              {monthlyOptions.map((option) => (
                <Button
                  aria-pressed={option.selected}
                  className="h-8 text-xs"
                  key={[...option.byDay, "|", ...option.monthDays].join(",")}
                  onClick={() =>
                    onChange({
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
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function RepeatEnds({
  allDay,
  onChange,
  pattern,
  start,
  timeZone,
}: Pick<
  ComponentProps<typeof RecurrenceEditor>,
  "allDay" | "onChange" | "pattern" | "start" | "timeZone"
>) {
  // What's chosen here opens its days, or has the focus in its number.
  const [isPicked, setIsPicked] = useState(false);
  const { end } = pattern;
  const until = (day: Temporal.PlainDate) =>
    onChange({
      ...pattern,
      end: {
        date: recurrenceUntilValue(day, allDay, timeZone),
        type: "until",
      },
    });
  const untilDay =
    end.type === "until" ? recurrenceEndDay(end.date, timeZone) : null;
  return (
    <div className="space-y-2">
      <span className="text-muted-foreground text-xs">Ends</span>
      {/* The day and the number take their button's place, so that nothing
          under them moves. */}
      <div className="grid grid-cols-3 gap-1.5">
        <Button
          aria-pressed={end.type === "none"}
          className="h-8 text-xs"
          onClick={() => onChange({ ...pattern, end: { type: "none" } })}
          type="button"
          variant={end.type === "none" ? "default" : "outline"}
        >
          Never
        </Button>
        {end.type === "until" ? (
          <DatePicker
            defaultOpen={isPicked}
            isDisabled={(day) => Temporal.PlainDate.compare(day, start) < 0}
            onChange={(day) => day && until(day)}
            value={untilDay}
          >
            <Button className="h-8 text-xs" type="button">
              {untilDay
                ? formatPlainDate(untilDay, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "Pick a date"}
            </Button>
          </DatePicker>
        ) : (
          <Button
            className="h-8 text-xs"
            onClick={() => {
              setIsPicked(true);
              until(untilDefaultDay(start, timeZone));
            }}
            type="button"
            variant="outline"
          >
            On date
          </Button>
        )}
        {end.type === "count" ? (
          <div className="flex items-center justify-center gap-2 text-xs">
            <CountField
              autoFocus={isPicked}
              label="Occurrences"
              max={MAX_OCCURRENCES}
              onValue={(count) =>
                onChange({ ...pattern, end: { count, type: "count" } })
              }
              value={end.count}
            />
            <span className="text-muted-foreground">
              {end.count === 1 ? "time" : "times"}
            </span>
          </div>
        ) : (
          <Button
            className="h-8 text-xs"
            onClick={() => {
              setIsPicked(true);
              onChange({
                ...pattern,
                end: { count: DEFAULT_OCCURRENCES, type: "count" },
              });
            }}
            type="button"
            variant="outline"
          >
            After
          </Button>
        )}
      </div>
    </div>
  );
}
