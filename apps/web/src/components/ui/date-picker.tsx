import type { ReactNode } from "react";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { pickerDateToTemporal, temporalToPickerDate } from "@/lib/temporal-utils";

/** Its child opens it. It closes on a pick. */
export function DatePicker({
  children,
  defaultOpen = false,
  isDisabled,
  month,
  noneLabel,
  note,
  onChange,
  value,
}: {
  children: ReactNode;
  defaultOpen?: boolean;
  isDisabled?: (day: Temporal.PlainDate) => boolean;
  /** A day of the month to open on, with none picked. */
  month?: Temporal.PlainDate;
  /** On a button under the days that picks none of them. */
  noneLabel?: string;
  /** Under the days: why some can't be picked. */
  note?: string | null;
  onChange: (day: Temporal.PlainDate | null) => void;
  value: Temporal.PlainDate | null;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const selected = value ? temporalToPickerDate(value) : undefined;
  const pick = (day: Temporal.PlainDate | null) => {
    setOpen(false);
    onChange(day);
  };
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-auto gap-0 p-0">
        <Calendar
          autoFocus
          defaultMonth={selected ?? (month && temporalToPickerDate(month))}
          disabled={
            isDisabled && ((date) => isDisabled(pickerDateToTemporal(date)))
          }
          mode="single"
          onSelect={(date) => pick(pickerDateToTemporal(date))}
          required
          selected={selected}
        />
        {note ? (
          <p className="text-muted-foreground px-3 pb-2 text-xs">{note}</p>
        ) : null}
        {noneLabel ? (
          <div className="border-t p-2">
            <Button
              className="w-full"
              onClick={() => pick(null)}
              type="button"
              variant="ghost"
            >
              {noneLabel}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
