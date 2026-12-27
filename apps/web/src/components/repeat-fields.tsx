"use client";

import { ToggleGroup } from "radix-ui";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * The panel's size. A press on Weekly mustn't move what's under it, so it finds
 * its place with room for every row (`data-measuring`). With no room below or
 * beside the editor, it opens as much higher as is missing below its button.
 * (Before Radix has measured that, it counts as no room at all, or the panel
 * would go above the button and grow upward too.) On a phone, where a sheet
 * grows upward, it's at its full height from the first pick on, so only that
 * one moves it. (That's more where the screen is narrow for its text, as the
 * days then take a second row.)
 */
export const REPEAT_PANEL =
  "data-measuring:min-h-82 [--lift:min(0px,var(--radix-popover-content-available-height,0px)-min(20.5rem,100vh-1rem))] max-md:[--lift:0px] mt-(--lift) max-h-[calc(var(--radix-popover-content-available-height)-var(--lift))] w-90 max-w-[calc(100vw-1rem)] overflow-y-auto max-md:has-data-picked:min-h-[min(max(25rem,40rem-60vw),var(--radix-popover-content-available-height))]";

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
          onClick={() => onDays(["MO", "TU", "WE", "TH", "FR"])}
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
  const [isPicked, setIsPicked] = useState(false);
  return (
    <ToggleGroup.Root
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fit,minmax(3rem,1fr))] gap-1.5"
      data-picked={isPicked || undefined}
      type="single"
      value={value}
    >
      {options.map((option) => (
        <ToggleGroup.Item asChild key={option.value} value={option.value}>
          <Button
            // On a phone 14px, less where "Monthly" would touch its border.
            className="h-8 px-0 text-xs max-md:text-[clamp(0.75rem,3.75vw,0.875rem)]"
            onClick={({ currentTarget }) => {
              if (option.value === value) {
                return;
              }
              const { top } = currentTarget.getBoundingClientRect();
              flushSync(() => {
                setIsPicked(true);
                onPick(option.value);
              });
              const grown = top - currentTarget.getBoundingClientRect().top;
              // A double click's second is on what has come under the pointer:
              // another option, or a day in the calendar of "On date".
              document.addEventListener(
                "click",
                (event) => {
                  if (grown || event.detail > 1) {
                    event.stopPropagation();
                  }
                },
                { capture: true, signal: AbortSignal.timeout(500) }
              );
              // It slides there with the options, or they'd be gone from under
              // the finger at once.
              if (
                grown &&
                !matchMedia("(prefers-reduced-motion: reduce)").matches
              ) {
                currentTarget.closest('[data-slot="popover-content"]')?.animate(
                  { translate: [`0 ${grown}px`, "0 0"] },
                  {
                    composite: "add",
                    duration: 200,
                    easing: "cubic-bezier(0.32, 0.72, 0, 1)",
                  }
                );
              }
            }}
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
