"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { scheduleDays } from "@kompose/state/schedule-days";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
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
  children,
  from,
  onClear,
  onPick,
  value,
}: {
  /** What the button says. */
  children: ReactNode;
  /** For an end, its start: near days before it aren't offered. */
  from?: Temporal.PlainDate | null;
  /** Offers "No date" too. */
  onClear?: () => void;
  onPick: (date: Temporal.PlainDate) => void;
  value: Temporal.PlainDate | null;
}) {
  const [open, setOpen] = useState(false);
  const today = useAtomValue(todayPlainDateAtom);
  const days = scheduleDays(today).filter(({ date }) =>
    date
      ? !from || Temporal.PlainDate.compare(date, from) >= 0
      : onClear && value
  );
  const pick = (date: Temporal.PlainDate | null) => {
    if (date) {
      onPick(date);
    } else {
      onClear?.();
    }
    setOpen(false);
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          className={cn(
            "justify-start gap-2 text-left text-xs font-medium",
            !value && "text-muted-foreground"
          )}
          type="button"
          variant="outline"
        >
          {children}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-auto gap-0 overflow-y-auto p-0"
      >
        <DayChoices days={days} onPick={pick} selected={value} />
      </PopoverContent>
    </Popover>
  );
}

/** Near days by name, then a month with every other day. */
export function DayChoices({
  days,
  onPick,
  selected,
}: {
  days: readonly ReturnType<typeof scheduleDays>[number][];
  onPick: (date: Temporal.PlainDate | null) => void;
  selected: Temporal.PlainDate | null;
}) {
  const selectedDate = selected ? temporalToPickerDate(selected) : undefined;
  return (
    <>
      {days.length > 0 ? (
        <div className="flex flex-col border-b p-1">
          {days.map(({ date, label }) => (
            <Button
              className="justify-between font-normal"
              key={label}
              onClick={() => onPick(date)}
              size="sm"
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
        // Opens on the month of the day picked, not today's.
        defaultMonth={selectedDate}
        mode="single"
        onSelect={(date) => onPick(pickerDateToTemporal(date))}
        required
        selected={selectedDate}
      />
    </>
  );
}
