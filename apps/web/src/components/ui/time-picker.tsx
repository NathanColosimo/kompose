"use client";

import { nearestSlotMinutes } from "@kompose/state/temporal-utils";
import { readTime } from "@kompose/task-parser/when";
import { Clock3 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

interface TimePickerProps {
  id?: string;
  /** For an end, its start ("HH:mm" or empty): a typed "9" is the next 9. */
  after?: string;
  /** "HH:mm" string or empty */
  value: string;
  onChange: (value: string) => void;
  /** Interval in minutes between options (default: 15) */
  step?: number;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  icon?: React.ReactNode;
  align?: "start" | "center" | "end";
}

function generateTimeSlots(step: number): string[] {
  const slots: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += step) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    slots.push(
      `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
    );
  }
  return slots;
}

// Shared: making one costs far more than using it, and the list has 96 times.
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

function formatTimeDisplay(value: string): string {
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return value;
  return timeFormat.format(Date.UTC(1970, 0, 1, h, m));
}

// Not made in the render: a new function would pull a scrolled list back to
// the active time each time the editor draws again.
const toCenter = (option: HTMLElement | null) =>
  option?.scrollIntoView({ block: "center" });
const toNearest = (option: HTMLElement | null) =>
  option?.scrollIntoView({ block: "nearest" });

/** Every slot of the day and the time typed, or the one set, in its place. */
function TimeOptions({
  after,
  onChange,
  onPick,
  step,
  value,
}: Required<Pick<TimePickerProps, "after" | "onChange" | "step" | "value">> & {
  onPick: (value: string) => void;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [arrowed, setArrowed] = useState<string | null>(null);
  // Half a time isn't wrong yet: only Enter says so, until the next letter.
  const [refused, setRefused] = useState(false);
  const [now] = useState(() => Temporal.Now.plainTimeISO());

  const slots = generateTimeSlots(step);
  const typed = text.trim();
  let current: string | undefined;
  if (typed) {
    current = readTime(
      typed,
      after ? Temporal.PlainTime.from(after) : undefined
    )?.toString({ smallestUnit: "minute" });
  } else {
    current =
      value || slots[nearestSlotMinutes(now.hour * 60 + now.minute, step) / step];
  }
  const active = arrowed ?? current;
  const scrollToActive = arrowed ? toNearest : toCenter;
  const options =
    current && !slots.includes(current) ? [...slots, current].sort() : slots;

  return (
    <>
      <div className="border-b p-1">
        <Input
          aria-activedescendant={active && `${listId}-${active}`}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded
          aria-label="Time"
          autoComplete="off"
          enterKeyHint="done"
          // A click elsewhere takes a typed time. The popover closes only
          // after that click, too late for "Save". Another browser tab takes
          // nothing: the field keeps the focus, and "3" may be half typed.
          onBlur={(e) => {
            const popover = e.target.closest("[data-slot=popover-content]");
            if (
              typed &&
              active &&
              e.target !== document.activeElement &&
              !popover?.contains(e.relatedTarget)
            ) {
              onChange(active);
            }
          }}
          onChange={(e) => {
            setText(e.target.value);
            setArrowed(null);
            setRefused(false);
          }}
          onKeyDown={(e) => {
            const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            // Tab takes a typed time too: the field is the only stop here.
            if (!(by || e.key === "Enter" || (e.key === "Tab" && typed))) {
              return;
            }
            e.preventDefault();
            // "Not a time" has no list to move in and nothing to pick.
            if (active && by) {
              setArrowed(options[options.indexOf(active) + by] ?? active);
            } else if (active) {
              onPick(active);
            } else {
              setRefused(true);
              // Or Ctrl+Enter would save the form with the old time.
              e.stopPropagation();
            }
          }}
          placeholder="Type a time"
          role="combobox"
          value={text}
        />
      </div>
      {/* Shorter where the popover is: it would scroll the field away. The
          height isn't known yet when the list scrolls to its time. */}
      <ScrollArea className="h-[min(280px,calc(var(--radix-popover-content-available-height,100vh)-3.5rem))]">
        {current ? (
          <div className="p-1" id={listId} role="listbox">
            {options.map((slot) => (
              <Button
                aria-selected={slot === active}
                className={cn(
                  "w-full justify-start tabular-nums",
                  slot === active && slot !== value && "bg-accent",
                  slot === active &&
                    "forced-colors:outline-2 forced-colors:outline-solid"
                )}
                id={`${listId}-${slot}`}
                key={slot}
                onClick={() => onPick(slot)}
                ref={slot === active ? scrollToActive : undefined}
                role="option"
                size="sm"
                tabIndex={-1}
                type="button"
                variant={slot === value ? "default" : "ghost"}
              >
                {formatTimeDisplay(slot)}
              </Button>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground p-3 text-xs" role="alert">
            <span aria-hidden={!refused}>
              {refused && "Not a time. "}Try 3:10pm or 15:10.
            </span>
          </p>
        )}
      </ScrollArea>
    </>
  );
}

export function TimePicker({
  id,
  after = "",
  value,
  onChange,
  step = 15,
  disabled = false,
  placeholder = "Time",
  className,
  icon,
  align = "start",
}: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const displayValue = value ? formatTimeDisplay(value) : null;

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          className={cn(
            "justify-start gap-2 text-left font-medium text-xs",
            !displayValue && "text-muted-foreground",
            className
          )}
          disabled={disabled}
          id={id}
          type="button"
          variant="outline"
        >
          {icon ?? <Clock3 className="size-4 shrink-0" />}
          <span className="truncate">{displayValue ?? placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className="w-[180px] gap-0 p-0"
        onOpenAutoFocus={(e) => {
          // On a touch screen the keyboard would cover the list, so there
          // it waits for a tap on the field.
          if (window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault();
            contentRef.current?.focus();
          }
        }}
        ref={contentRef}
      >
        <TimeOptions
          after={after}
          onChange={onChange}
          onPick={(time) => {
            onChange(time);
            setOpen(false);
          }}
          step={step}
          value={value}
        />
      </PopoverContent>
    </Popover>
  );
}
