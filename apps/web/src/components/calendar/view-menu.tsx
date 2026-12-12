"use client";

import { visibleDaysCountAtom } from "@kompose/state/atoms/current-date";
import { useAtomValue, useSetAtom } from "jotai";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  chooseDayCountAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";

const DAY_COUNTS = [1, 2, 3, 4, 5, 6, WEEK_DAYS];

function viewName(count: number) {
  if (count === 1) {
    return "Day";
  }
  return count === WEEK_DAYS ? "Week" : `${count} days`;
}

/**
 * The toolbar's View menu. The button names the days shown, which a narrow
 * window can make fewer than the choice checked in the menu.
 */
export function ViewMenu() {
  const chosenCount = useAtomValue(visibleDaysCountAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const shownCount = useAtomValue(visibleDaysAtom).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-1.5" size="lg" variant="ghost">
          {viewName(shownCount)}
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup
          onValueChange={(value) => chooseDayCount(Number(value))}
          value={String(chosenCount)}
        >
          {DAY_COUNTS.map((count) => (
            <DropdownMenuRadioItem key={count} value={String(count)}>
              {viewName(count)}
              {/* The keys that pick it (calendar-hotkeys.tsx); 7 also picks the week. */}
              <Kbd className="ml-auto">{count === WEEK_DAYS ? "W" : count}</Kbd>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
