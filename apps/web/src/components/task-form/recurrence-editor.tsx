"use client";

import type { TaskRecurrence } from "@kompose/api/routers/task/contract";
import type {
  TaskRecurrenceEditorState,
  TaskRecurrenceFrequency,
} from "@kompose/state/task-recurrence";
import {
  buildTaskRecurrence,
  getTaskRecurrenceDisplayText,
  getTaskRecurrenceEditorState,
  getTaskRecurrenceIntervalLabel,
  toggleTaskRecurrenceDay,
} from "@kompose/state/task-recurrence";
import { CalendarIcon, Repeat } from "lucide-react";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import {
  CountField,
  RepeatEndOptions,
  RepeatWeekdays,
} from "@/components/repeat-fields";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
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
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

interface RecurrenceEditorProps {
  /** Why it can't be saved. The form says it too, but the panel covers it. */
  error?: string | null;
  onChange: (recurrence: TaskRecurrence | null) => void;
  /** The day a new repeat starts from. */
  start: Temporal.PlainDate;
  value: TaskRecurrence | null;
}

/** Each change is the form's at once, as in the event editor. */
export function RecurrenceEditor(props: RecurrenceEditorProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          className={cn(
            "justify-start gap-2 text-left text-xs font-medium",
            !props.value && "text-muted-foreground"
          )}
          variant="outline"
        >
          <Repeat className="size-4 shrink-0" />
          <span className="truncate">
            {getTaskRecurrenceDisplayText(props.value)}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-[360px] max-w-[calc(100vw-1rem)] overflow-y-auto p-4"
        collisionPadding={8}
      >
        <RecurrenceForm {...props} />
      </PopoverContent>
    </Popover>
  );
}

function RecurrenceForm({
  error,
  onChange,
  start,
  value,
}: RecurrenceEditorProps) {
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
      <div className="flex items-center gap-2 text-xs">
        <Select
          onValueChange={(next) => {
            if (next === "none") {
              onChange(null);
            } else {
              update({ freq: next as TaskRecurrenceFrequency });
            }
          }}
          value={value?.freq ?? "none"}
        >
          <SelectTrigger aria-label="Repeat" className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            <SelectItem value="DAILY">Daily</SelectItem>
            <SelectItem value="WEEKLY">Weekly</SelectItem>
            <SelectItem value="MONTHLY">Monthly</SelectItem>
            <SelectItem value="YEARLY">Yearly</SelectItem>
          </SelectContent>
        </Select>
        {value ? (
          <>
            <span className="text-muted-foreground">every</span>
            <CountField
              label="Repeat every"
              max={99}
              onValue={(next) => update({ interval: next })}
              value={interval}
            />
            <span className="text-muted-foreground">
              {getTaskRecurrenceIntervalLabel(freq, interval)}
            </span>
          </>
        ) : null}
      </div>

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
          on day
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
              if (end !== endType) {
                // Three months on, opened to change at once.
                update({
                  endType: end,
                  until: until ?? start.add({ months: 3 }),
                });
              }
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
          {error ? <p className="text-destructive text-xs">{error}</p> : null}
        </div>
      ) : null}
    </>
  );
}
