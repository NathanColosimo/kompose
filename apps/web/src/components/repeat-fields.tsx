"use client";

import { ToggleGroup } from "radix-ui";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPlainDate } from "@/lib/temporal-utils";

/**
 * The panel's size. On a phone it has room for every row from the start: a
 * sheet grows upward, and a second tap would hit what moved under the finger.
 */
export const REPEAT_PANEL =
  "w-[360px] max-w-[calc(100vw-1rem)] max-md:min-h-[min(27rem,var(--radix-popover-content-available-height))]";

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

/** Every choice at once, side by side, on two lines where they don't fit. */
function RepeatOptions<Value extends string>({
  label,
  onPick,
  options,
  value,
}: {
  label: string;
  onPick: (value: Value) => void;
  options: readonly { label: string; value: Value }[];
  /** None is lit for a rule the editor can't shape. */
  value: string;
}) {
  return (
    <ToggleGroup.Root
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fit,minmax(3rem,1fr))] gap-1.5"
      onValueChange={(next) => {
        // Empty for a press on the lit one, which stays lit.
        const picked = options.find((option) => option.value === next);
        if (picked) {
          onPick(picked.value);
        }
      }}
      type="single"
      value={value}
    >
      {options.map((option) => (
        <ToggleGroup.Item asChild key={option.value} value={option.value}>
          <Button
            className="h-8 px-0 text-xs"
            size="sm"
            type="button"
            variant={value === option.value ? "default" : "outline"}
          >
            {option.label}
          </Button>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

const FREQUENCIES = [
  { label: "Never", value: "none" },
  { label: "Daily", value: "DAILY" },
  { label: "Weekly", value: "WEEKLY" },
  { label: "Monthly", value: "MONTHLY" },
  { label: "Yearly", value: "YEARLY" },
] as const;

/** How often it repeats, in the phone's words. */
export function RepeatFrequencies({
  onPick,
  value,
}: {
  onPick: (frequency: (typeof FREQUENCIES)[number]["value"]) => void;
  value: (typeof FREQUENCIES)[number]["value"] | "custom";
}) {
  return (
    <RepeatOptions
      label="Repeat"
      onPick={onPick}
      options={FREQUENCIES}
      value={value}
    />
  );
}

const ENDS = [
  { label: "Never", value: "never" },
  { label: "On date", value: "until" },
  { label: "After", value: "count" },
] as const;

/** How a repeat ends; the date or count for the picked one goes below. */
export function RepeatEndOptions({
  onPick,
  value,
}: {
  onPick: (end: (typeof ENDS)[number]["value"]) => void;
  value: (typeof ENDS)[number]["value"];
}) {
  return (
    <>
      <span className="text-muted-foreground block text-xs">Ends</span>
      <RepeatOptions
        label="Ends"
        onPick={onPick}
        options={ENDS}
        value={value}
      />
    </>
  );
}

/** When a repeat ends, for an editor's row, or "" when it doesn't. */
export function repeatEnds(
  count: number | null | undefined,
  until: Temporal.PlainDate | null | undefined
) {
  if (until) {
    return `until ${formatPlainDate(until, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  return count ? `· ${count === 1 ? "once" : `${count} times`}` : "";
}
