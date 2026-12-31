import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const PRESETS = [
  { label: "15m", value: 15 },
  { label: "30m", value: 30 },
  { label: "45m", value: 45 },
  { label: "1h", value: 60 },
  { label: "1.5h", value: 90 },
  { label: "2h", value: 120 },
  { label: "3h", value: 180 },
  { label: "4h", value: 240 },
] as const;

/** Its child opens it. */
export function DurationPicker({
  children,
  onChange,
  value,
}: {
  children: ReactNode;
  onChange: (minutes: number) => void;
  /** In minutes. */
  value: number;
}) {
  const [open, setOpen] = useState(false);
  const [customInput, setCustomInput] = useState("");

  const pick = (minutes: number) => {
    // Not for "0", or a field left empty.
    if (minutes > 0) {
      onChange(minutes);
      setCustomInput("");
      setOpen(false);
    }
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-[220px] p-3">
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-1.5">
            {PRESETS.map((preset) => (
              <Button
                className="h-8 px-2 text-xs"
                key={preset.value}
                onClick={() => pick(preset.value)}
                size="sm"
                type="button"
                variant={value === preset.value ? "default" : "outline"}
              >
                {preset.label}
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Input
              // On a touch screen the keyboard would cover the lengths.
              autoFocus={!window.matchMedia("(pointer: coarse)").matches}
              className="h-7 flex-1 text-xs"
              min={5}
              // Leaving takes what's typed, as in the time picker.
              onBlur={(e) => {
                const popover = e.target.closest("[data-slot=popover-content]");
                const minutes = Number.parseInt(customInput, 10);
                if (minutes > 0 && !popover?.contains(e.relatedTarget)) {
                  onChange(minutes);
                }
              }}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  pick(Number.parseInt(customInput, 10));
                }
              }}
              placeholder={
                PRESETS.some((preset) => preset.value === value)
                  ? "Custom min"
                  : `${value} min`
              }
              step={5}
              type="number"
              value={customInput}
            />
            <Button
              className="h-7 px-2 text-xs"
              disabled={!customInput}
              onClick={() => pick(Number.parseInt(customInput, 10))}
              size="sm"
              type="button"
              variant="outline"
            >
              Set
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
