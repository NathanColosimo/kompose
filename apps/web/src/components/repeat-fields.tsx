"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const NON_DIGITS = /\D/gu;

/**
 * A whole number typed freely: the draft can be empty or half-typed while
 * the field has focus; only a valid number is passed on, and leaving the
 * field shows the last one.
 */
export function CountField({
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

/** From Sunday, as the calendar's weeks are. */
const WEEKDAYS = [
  { label: "Sun", value: "SU" },
  { label: "Mon", value: "MO" },
  { label: "Tue", value: "TU" },
  { label: "Wed", value: "WE" },
  { label: "Thu", value: "TH" },
  { label: "Fri", value: "FR" },
  { label: "Sat", value: "SA" },
] as const;

type Weekday = (typeof WEEKDAYS)[number]["value"];

const MON_TO_FRI: Weekday[] = ["MO", "TU", "WE", "TH", "FR"];

/** The days a weekly repeat falls on. */
export function RepeatWeekdays({
  days,
  onDays,
  onToggle,
}: {
  days: readonly string[];
  onDays: (days: Weekday[]) => void;
  onToggle: (day: Weekday) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs">On days</span>
        {/* Every weekday in one click, as Google Calendar offers. */}
        <Button
          onClick={() => onDays(MON_TO_FRI)}
          size="sm"
          type="button"
          variant="outline"
        >
          Mon–Fri
        </Button>
      </div>
      <div className="flex flex-wrap justify-between gap-0.5">
        {WEEKDAYS.map((day) => {
          const active = days.includes(day.value);
          return (
            <Button
              aria-label={day.label}
              aria-pressed={active}
              className="size-8 rounded-full p-0 text-xs"
              key={day.value}
              onClick={() => onToggle(day.value)}
              size="icon"
              type="button"
              variant={active ? "default" : "outline"}
            >
              {day.label.slice(0, 2)}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

const ENDS = [
  { label: "Never", value: "never" },
  { label: "On date", value: "until" },
  { label: "After", value: "count" },
] as const;

/**
 * How a repeat ends: three equal options in one row, as on the phone; the
 * date or count for the picked one goes below.
 */
export function RepeatEndOptions({
  onPick,
  value,
}: {
  onPick: (end: (typeof ENDS)[number]["value"]) => void;
  value: (typeof ENDS)[number]["value"];
}) {
  return (
    <>
      <span className="text-muted-foreground text-xs">Ends</span>
      <div className="grid grid-cols-3 gap-1.5">
        {ENDS.map((option) => (
          <Button
            aria-pressed={value === option.value}
            className="h-8 text-xs"
            key={option.value}
            onClick={() => onPick(option.value)}
            size="sm"
            type="button"
            variant={value === option.value ? "default" : "outline"}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </>
  );
}
