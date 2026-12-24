"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { scheduleDays } from "@kompose/state/schedule-days";
import { useAtomValue } from "jotai";
import { useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { VALUE } from "@/components/editor-row";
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

/** A button that opens the days to pick from: near ones by name, then a month. */
export function DatePicker({
  before = "",
  from,
  label,
  onClear,
  onPick,
  value,
}: {
  /** A word before the day: "Due Mon, Dec 28". */
  before?: string;
  /** For an end, its start: near days before it aren't offered. */
  from?: Temporal.PlainDate | null;
  /** What the day is for, and what the button says without one. */
  label: string;
  /** Offers "No date" too. */
  onClear?: () => void;
  onPick: (date: Temporal.PlainDate) => void;
  value: Temporal.PlainDate | null;
}) {
  const [open, setOpen] = useState(false);
  // Where the picker was last pressed; null after a key.
  const pressedRef = useRef<{ x: number; y: number } | null>(null);
  const today = useAtomValue(todayPlainDateAtom);
  const days = scheduleDays(today).filter(({ date }) =>
    date
      ? !from || Temporal.PlainDate.compare(date, from) >= 0
      : onClear && value
  );
  const day =
    value &&
    formatPlainDate(value, {
      day: "numeric",
      month: "short",
      weekday: "short",
    });
  const pick = (date: Temporal.PlainDate | null) => {
    if (date) {
      onPick(date);
    } else {
      onClear?.();
    }
    setOpen(false);
    // A double click's second press lands beside the picker that has closed. It
    // would close the editor under it, or start an event in the grid. Presses
    // elsewhere are meant.
    const pressed = pressedRef.current;
    if (!pressed) {
      return;
    }
    const signal = AbortSignal.timeout(700);
    for (const type of ["pointerdown", "mousedown", "click"] as const) {
      window.addEventListener(
        type,
        (event) => {
          if (
            event.target instanceof Element &&
            !event.target.closest('[role="dialog"]') &&
            Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <
              24
          ) {
            event.stopPropagation();
            if (type === "mousedown") {
              // Losing the focus closes the editor too.
              event.preventDefault();
            }
          }
        },
        { capture: true, signal }
      );
    }
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label={day ? `${label}: ${day}` : label}
          className={cn(VALUE, !day && "text-muted-foreground")}
          type="button"
          variant="ghost"
        >
          {day ? before + day : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-auto gap-0 overflow-y-auto p-0"
        onKeyDownCapture={() => {
          pressedRef.current = null;
        }}
        onPointerDownCapture={(event) => {
          pressedRef.current = { x: event.clientX, y: event.clientY };
        }}
      >
        <DayChoices
          days={days}
          month={value ?? from}
          onPick={pick}
          selected={value}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Near days by name, then a month with every other day. */
export function DayChoices({
  days,
  month,
  onPick,
  selected,
}: {
  days: readonly ReturnType<typeof scheduleDays>[number][];
  /** A day in the month to open on, instead of today's. */
  month?: Temporal.PlainDate | null;
  onPick: (date: Temporal.PlainDate | null) => void;
  selected: Temporal.PlainDate | null;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  return (
    <>
      {days.length > 0 ? (
        <div className="flex flex-col border-b p-1">
          {days.map(({ date, label }) => (
            <Button
              className="justify-between font-normal"
              key={label}
              onClick={() => onPick(date)}
              type="button"
              variant="ghost"
            >
              {label}
              {date ? (
                <span className="text-muted-foreground">
                  {formatPlainDate(date, {
                    day: "numeric",
                    month: "short",
                    weekday: "short",
                  })}
                </span>
              ) : null}
            </Button>
          ))}
        </div>
      ) : null}
      <Calendar
        defaultMonth={month ? temporalToPickerDate(month) : undefined}
        mode="single"
        onSelect={(date) => onPick(pickerDateToTemporal(date))}
        required
        selected={selected ? temporalToPickerDate(selected) : undefined}
        today={temporalToPickerDate(today)}
      />
    </>
  );
}
