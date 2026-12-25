"use client";

import { weekOf } from "@kompose/state/temporal-utils";
import { useAtom } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { chosenFirstDayAtom, localFirstDay } from "@/state/week";
import { SettingsSection } from "./settings-section";

const nameOf = (weekday: number) =>
  weekOf(Temporal.Now.plainDateISO(), weekday).toLocaleString("en", {
    weekday: "long",
  });

const CHOICES = ["auto", 7, 1, 6] as const;

export function WeekSettings() {
  const [chosen, choose] = useAtom(chosenFirstDayAtom);
  return (
    <SettingsSection
      description="For Week, Month and the date pickers on this device."
      title="Calendar"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <label className="min-w-0 flex-1 text-sm" htmlFor="first-day">
          Week starts on
        </label>
        <Select
          onValueChange={(value) => {
            const choice = CHOICES.find((each) => String(each) === value);
            choose(choice ?? "auto");
          }}
          value={String(chosen)}
        >
          <SelectTrigger id="first-day">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CHOICES.map((choice) => (
              <SelectItem key={choice} value={String(choice)}>
                {choice === "auto"
                  ? `Automatic (${nameOf(localFirstDay())})`
                  : nameOf(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </SettingsSection>
  );
}
