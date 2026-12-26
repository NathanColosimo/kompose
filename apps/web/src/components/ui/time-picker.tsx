"use client";

import { nearestSlotMinutes } from "@kompose/state/temporal-utils";
import { Clock3 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

interface TimePickerProps {
  id?: string;
  focusSelection?: boolean;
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

export function TimePicker({
  id,
  focusSelection,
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
  const initialOptionRef = useRef<HTMLButtonElement | null>(null);

  const slots = useMemo(() => generateTimeSlots(step), [step]);

  // Keep the actual value until the user chooses a slot. Synced events
  // can fall between slots and an empty picker starts at 8 AM.
  const [hour, minute] = (value || "08:00").split(":").map(Number);
  const initialIndex = nearestSlotMinutes(hour * 60 + minute, step) / step;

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
        className="w-[180px] p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const option = initialOptionRef.current;
          option?.scrollIntoView({ block: "center", behavior: "instant" });
          if (focusSelection) {
            option?.focus({ preventScroll: true });
          }
        }}
      >
        <ScrollArea className="h-[280px]">
          <div className="p-1">
            {slots.map((slot, index) => {
              const isSelected = slot === value;
              return (
                <Button
                  className="w-full justify-start tabular-nums"
                  key={slot}
                  onClick={() => {
                    onChange(slot);
                    setOpen(false);
                  }}
                  ref={index === initialIndex ? initialOptionRef : undefined}
                  size="sm"
                  type="button"
                  variant={isSelected ? "default" : "ghost"}
                >
                  {formatTimeDisplay(slot)}
                </Button>
              );
            })}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
