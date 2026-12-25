"use client";

import type { TaskRecurrence } from "@kompose/api/routers/task/contract";
import type { TaskRecurrenceEditorState } from "@kompose/state/task-recurrence";
import {
  buildTaskRecurrence,
  getTaskRecurrenceDisplayText,
  getTaskRecurrenceEditorState,
  getTaskRecurrenceIntervalLabel,
  toggleTaskRecurrenceDay,
} from "@kompose/state/task-recurrence";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
import { VALUE } from "@/components/editor-row";
import {
  CountField,
  REPEAT_PANEL,
  RepeatEndOptions,
  RepeatFrequencies,
  RepeatWeekdays,
  repeatEnds,
} from "@/components/repeat-fields";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

interface RecurrenceEditorProps {
  onChange: (recurrence: TaskRecurrence | null) => void;
  onOpenChange?: (isOpen: boolean) => void;
  /** The day a new repeat starts from. */
  start: Temporal.PlainDate;
  value: TaskRecurrence | null;
}

/** Each change is the form's at once, as in the event editor. */
export function RecurrenceEditor(props: RecurrenceEditorProps) {
  const ends = repeatEnds(
    props.value?.count,
    props.value?.until ? Temporal.PlainDate.from(props.value.until) : null
  );
  return (
    <Popover onOpenChange={props.onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          className={cn(
            VALUE,
            "gap-1",
            !props.value && "text-muted-foreground"
          )}
          type="button"
          variant="ghost"
        >
          <span className="truncate">
            {getTaskRecurrenceDisplayText(props.value)}
          </span>
          {ends ? <span className="shrink-0">{ends}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          REPEAT_PANEL,
          "max-h-(--radix-popover-content-available-height) overflow-y-auto p-4"
        )}
        collisionPadding={8}
      >
        <RecurrenceForm {...props} />
      </PopoverContent>
    </Popover>
  );
}

function RecurrenceForm({ onChange, start, value }: RecurrenceEditorProps) {
  const [untilOpen, setUntilOpen] = useState(false);
  // Its own while the panel is open: a rule keeps only its own kind's fields,
  // so the days would be gone after a look at "Monthly".
  const [state, setState] = useState(() =>
    getTaskRecurrenceEditorState(value, start)
  );
  const { byDay, byMonthDay, count, endType, freq, interval, until } = state;
  const update = (changed: Partial<TaskRecurrenceEditorState>) => {
    const next = { ...state, ...changed };
    setState(next);
    onChange(buildTaskRecurrence(next));
  };

  return (
    <>
      <RepeatFrequencies
        onPick={(next) => {
          if (next === "none") {
            onChange(null);
          } else {
            update({ freq: next });
          }
        }}
        value={value?.freq ?? "none"}
      />
      {value ? (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          Every
          <CountField
            label="Repeat every"
            max={99}
            onValue={(next) => update({ interval: next })}
            value={interval}
          />
          {getTaskRecurrenceIntervalLabel(freq, interval)}
        </div>
      ) : null}

      {value?.freq === "WEEKLY" ? (
        <RepeatWeekdays
          days={byDay}
          onDays={(days) => update({ byDay: days })}
          onToggle={(day) =>
            update({ byDay: toggleTaskRecurrenceDay(byDay, day) })
          }
        />
      ) : null}

      {value?.freq === "MONTHLY" ? (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          On day
          <CountField
            label="Day of the month"
            max={31}
            onValue={(next) => update({ byMonthDay: next })}
            value={byMonthDay}
          />
        </div>
      ) : null}

      {value ? (
        <div className="space-y-2">
          <RepeatEndOptions
            onPick={(end) => {
              setUntilOpen(end === "until");
              // Three months on, opened to change at once.
              update({
                endType: end,
                until: until ?? start.add({ months: 3 }),
              });
            }}
            value={endType}
          />
          {endType === "until" && until ? (
            <Popover onOpenChange={setUntilOpen} open={untilOpen}>
              <PopoverTrigger asChild>
                <Button className="h-8 gap-1.5 px-2 text-xs" variant="outline">
                  <CalendarIcon className="size-3.5" />
                  {formatPlainDate(until, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  defaultMonth={temporalToPickerDate(until)}
                  // The repeat can't end before the task starts.
                  disabled={{ before: temporalToPickerDate(start) }}
                  mode="single"
                  onSelect={(date) => {
                    update({ until: pickerDateToTemporal(date) });
                    setUntilOpen(false);
                  }}
                  required
                  selected={temporalToPickerDate(until)}
                />
              </PopoverContent>
            </Popover>
          ) : null}
          {endType === "count" ? (
            <div className="text-muted-foreground flex items-center gap-2 text-xs">
              <CountField
                label="Number of times"
                max={999}
                onValue={(next) => update({ count: next })}
                value={count}
              />
              {count === 1 ? "time" : "times"}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
