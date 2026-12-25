"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { scheduleDays } from "@kompose/state/schedule-days";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { readDay } from "@kompose/task-parser/when";
import { useAtomValue } from "jotai";
import { useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { VALUE } from "@/components/editor-row";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { keepKeyboardDown } from "@/components/ui/time-picker";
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
        className="max-h-(--radix-popover-content-available-height) w-60 gap-0 overflow-y-auto p-0"
        onKeyDownCapture={() => {
          pressedRef.current = null;
        }}
        onOpenAutoFocus={keepKeyboardDown}
        onPointerDownCapture={(event) => {
          pressedRef.current = { x: event.clientX, y: event.clientY };
        }}
      >
        <DayChoices
          days={days}
          month={value ?? from}
          onLeave={pick}
          onPick={pick}
          selected={value}
        />
      </PopoverContent>
    </Popover>
  );
}

/** A field to type a day in, near days by name, then a month with all others. */
export function DayChoices({
  days,
  month,
  onLeave,
  onPick,
  selected,
}: {
  days: readonly ReturnType<typeof scheduleDays>[number][];
  /** A day in the month to open on, instead of today's. */
  month?: Temporal.PlainDate | null;
  /** Takes a typed day at a click elsewhere, where that can't do harm. */
  onLeave?: (date: Temporal.PlainDate) => void;
  onPick: (date: Temporal.PlainDate | null) => void;
  selected: Temporal.PlainDate | null;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const [text, setText] = useState("");
  const typed = text.trim().toLowerCase();
  // What Enter picks: the day typed or gone to by arrow, or the one set.
  const [day, setDay] = useState(selected);
  // Half a word isn't wrong yet: only Enter says so, until the next letter.
  const [refused, setRefused] = useState(false);
  const [shown, setShown] = useState(month ?? today);
  const goTo = (next: Temporal.PlainDate | null) => {
    setDay(next);
    if (next) {
      setShown(next);
    }
  };
  return (
    <>
      <div className="relative border-b p-1">
        <Input
          aria-label="Day"
          autoComplete="off"
          className="pr-28"
          enterKeyHint="done"
          // A click elsewhere takes a typed day. The popover closes only
          // after that click, too late for "Save". Another browser tab takes
          // nothing: the field keeps the focus, and "mar 1" may be half typed.
          onBlur={(e) => {
            const popover = e.target.closest("[data-slot=popover-content]");
            if (
              typed &&
              day &&
              e.target !== document.activeElement &&
              !popover?.contains(e.relatedTarget)
            ) {
              onLeave?.(day);
            }
          }}
          onChange={(e) => {
            const next = e.target.value.trim().toLowerCase();
            setText(e.target.value);
            setRefused(false);
            goTo(
              next
                ? (days.find(({ label }) => label.toLowerCase() === next)
                    ?.date ?? readDay(next, today))
                : selected
            );
          }}
          onKeyDown={(e) => {
            const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!(by || e.key === "Enter" || (e.key === "Tab" && typed))) {
              return;
            }
            e.preventDefault();
            // "Not a day" has nothing to go on from.
            const current = day ?? (by && !typed ? today : null);
            if (current && by) {
              goTo(current.add({ days: by }));
            } else if (current) {
              onPick(current);
            } else {
              setRefused(true);
            }
          }}
          placeholder="Type a day"
          value={text}
        />
        {/* In the field, so nothing moves while somebody types. */}
        <p
          className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs"
          role="status"
        >
          {typed &&
            (day ? (
              formatDayLabel(day, today)
            ) : (
              <span aria-hidden={!refused}>
                {refused && "Not a day. "}Try mar 18
              </span>
            ))}
        </p>
      </div>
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
        className="mx-auto"
        // Of one height, or a phone's sheet would move the field as a typed day
        // turns to a longer month.
        fixedWeeks
        mode="single"
        month={temporalToPickerDate(shown)}
        onMonthChange={(first) => setShown(pickerDateToTemporal(first))}
        onSelect={(date) => onPick(pickerDateToTemporal(date))}
        required
        selected={day ? temporalToPickerDate(day) : undefined}
        today={temporalToPickerDate(today)}
      />
    </>
  );
}
