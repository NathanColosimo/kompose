"use client";

import type { TaskRecurrence } from "@kompose/api/routers/task/contract";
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
import { CalendarIcon, Repeat, X } from "lucide-react";
import { useCallback, useId, useMemo, useReducer, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

type RecurrenceAction =
  | { type: "reset"; state: TaskRecurrenceEditorState }
  | { type: "set-freq"; freq: TaskRecurrenceFrequency }
  | { type: "set-interval"; interval: number }
  | { type: "toggle-day"; day: TaskRecurrenceDayCode }
  | { type: "set-month-day"; byMonthDay: number }
  | { type: "set-end-type"; endType: TaskRecurrenceEndType }
  | { type: "set-until"; until: Temporal.PlainDate | null }
  | { type: "set-count"; count: number };

function recurrenceReducer(
  state: TaskRecurrenceEditorState,
  action: RecurrenceAction
): TaskRecurrenceEditorState {
  switch (action.type) {
    case "reset":
      return action.state;
    case "set-freq":
      return { ...state, freq: action.freq };
    case "set-interval":
      return { ...state, interval: action.interval };
    case "toggle-day":
      return {
        ...state,
        byDay: toggleTaskRecurrenceDay(state.byDay, action.day),
      };
    case "set-month-day":
      return { ...state, byMonthDay: action.byMonthDay };
    case "set-end-type":
      return { ...state, endType: action.endType };
    case "set-until":
      return { ...state, until: action.until };
    case "set-count":
      return { ...state, count: action.count };
    default:
      return state;
  }
}

interface RecurrenceEditorProps {
  id?: string;
  onChange: (recurrence: TaskRecurrence | null) => void;
  /** Reference date for defaults (typically the task's startDate) */
  referenceDate?: Temporal.PlainDate | null;
  value: TaskRecurrence | null;
}

export function RecurrenceEditor({
  id,
  value,
  onChange,
  referenceDate,
}: RecurrenceEditorProps) {
  const [open, setOpen] = useState(false);

  const displayText = getTaskRecurrenceDisplayText(value);

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          className={cn(
            "justify-start gap-2 text-left text-xs font-medium",
            !value && "text-muted-foreground"
          )}
          id={id}
          variant="outline"
        >
          <Repeat className="size-4 shrink-0" />
          <span className="truncate">{displayText}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-80 space-y-4 overflow-y-auto p-4"
        collisionPadding={8}
      >
        <RecurrenceForm
          onChange={onChange}
          onClose={() => setOpen(false)}
          referenceDate={referenceDate}
          value={value}
        />
      </PopoverContent>
    </Popover>
  );
}

function RecurrenceForm({
  value,
  onChange,
  onClose,
  referenceDate,
}: RecurrenceEditorProps & { onClose: () => void }) {
  const frequencyId = useId();
  const initialFields = useMemo(
    () => getTaskRecurrenceEditorState(value, referenceDate),
    [referenceDate, value]
  );

  const [state, dispatch] = useReducer(recurrenceReducer, initialFields);
  const { freq, interval, byDay, byMonthDay, endType, until, count } = state;

  const handleApply = useCallback(() => {
    onChange(buildTaskRecurrence(state));
    onClose();
  }, [state, onChange, onClose]);

  const handleClear = useCallback(() => {
    onChange(null);
    onClose();
  }, [onChange, onClose]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Label className="text-muted-foreground text-xs" htmlFor={frequencyId}>
          Repeat
        </Label>
        <Select
          onValueChange={(v) =>
            dispatch({ freq: v as TaskRecurrenceFrequency, type: "set-freq" })
          }
          value={freq}
        >
          <SelectTrigger className="h-8 w-30 text-xs" id={frequencyId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="DAILY">Daily</SelectItem>
            <SelectItem value="WEEKLY">Weekly</SelectItem>
            <SelectItem value="MONTHLY">Monthly</SelectItem>
            <SelectItem value="YEARLY">Yearly</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <Label
          className="text-muted-foreground text-xs"
          htmlFor="recurrence-interval"
        >
          Every
        </Label>
        <Input
          className="h-7 w-14 px-2 text-xs"
          id="recurrence-interval"
          min={1}
          onChange={(event) =>
            dispatch({
              interval: Number.parseInt(event.target.value, 10) || 1,
              type: "set-interval",
            })
          }
          type="number"
          value={interval}
        />
        <span className="text-muted-foreground text-xs">
          {getTaskRecurrenceIntervalLabel(freq, interval)}
        </span>
      </div>

      {freq === "WEEKLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On days</span>
          <div className="flex flex-wrap gap-1">
            {TASK_RECURRENCE_DAYS.map((day) => {
              const active = byDay.includes(day.value);
              return (
                <Button
                  className="size-8 rounded-full p-0 text-xs"
                  key={day.value}
                  onClick={() =>
                    dispatch({ day: day.value, type: "toggle-day" })
                  }
                  size="icon"
                  type="button"
                  variant={active ? "default" : "outline"}
                >
                  {day.shortLabel}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {freq === "MONTHLY" && (
        <div className="flex items-center gap-2">
          <Label
            className="text-muted-foreground text-xs"
            htmlFor="recurrence-monthday"
          >
            On day
          </Label>
          <Input
            className="h-7 w-14 px-2 text-xs"
            id="recurrence-monthday"
            max={31}
            min={1}
            onChange={(event) =>
              dispatch({
                byMonthDay: Number.parseInt(event.target.value, 10) || 1,
                type: "set-month-day",
              })
            }
            type="number"
            value={byMonthDay}
          />
          <span className="text-muted-foreground text-xs">of the month</span>
        </div>
      )}

      <div className="space-y-2">
        <span className="text-muted-foreground text-xs">Ends</span>
        <div className="space-y-2">
          <Button
            className="h-8 w-full justify-start text-xs"
            onClick={() => dispatch({ endType: "never", type: "set-end-type" })}
            size="sm"
            type="button"
            variant={endType === "never" ? "default" : "outline"}
          >
            Never
          </Button>

          <div className="flex items-center gap-2">
            <Button
              className="h-8 shrink-0 text-xs"
              onClick={() =>
                dispatch({ endType: "until", type: "set-end-type" })
              }
              size="sm"
              type="button"
              variant={endType === "until" ? "default" : "outline"}
            >
              On
            </Button>
            {endType === "until" && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    className="h-7 gap-1.5 px-2 text-xs"
                    variant="outline"
                  >
                    <CalendarIcon className="size-3" />
                    {until
                      ? formatPlainDate(until, {
                          day: "numeric",
                          month: "short",
                        })
                      : "Select"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto p-0">
                  <Calendar
                    // The repeat can't end before the task starts.
                    disabled={
                      referenceDate
                        ? { before: temporalToPickerDate(referenceDate) }
                        : undefined
                    }
                    mode="single"
                    onSelect={(date) =>
                      dispatch({
                        type: "set-until",
                        until: date ? pickerDateToTemporal(date) : null,
                      })
                    }
                    selected={until ? temporalToPickerDate(until) : undefined}
                  />
                </PopoverContent>
              </Popover>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              className="h-8 shrink-0 text-xs"
              onClick={() =>
                dispatch({ endType: "count", type: "set-end-type" })
              }
              size="sm"
              type="button"
              variant={endType === "count" ? "default" : "outline"}
            >
              After
            </Button>
            {endType === "count" && (
              <>
                <Input
                  className="h-7 w-14 px-2 text-xs"
                  min={1}
                  onChange={(event) =>
                    dispatch({
                      count: Number.parseInt(event.target.value, 10) || 1,
                      type: "set-count",
                    })
                  }
                  type="number"
                  value={count}
                />
                <span className="text-muted-foreground text-xs">times</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex justify-between border-t pt-3">
        <Button
          className="text-destructive gap-1"
          onClick={handleClear}
          size="sm"
          type="button"
          variant="ghost"
        >
          <X className="size-3.5" />
          Clear
        </Button>
        <Button
          disabled={endType === "until" && !until}
          onClick={handleApply}
          size="sm"
          type="button"
        >
          Apply
        </Button>
      </div>
    </div>
  );
}
