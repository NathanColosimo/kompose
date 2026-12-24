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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  calendarViewAtom,
  chooseDayCountAtom,
  showAgendaAtom,
  showMonthAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";

const DAY_COUNTS = [1, 2, 3, 4, 5, 6, WEEK_DAYS];
const AGENDA = "agenda";
const MONTH = "month";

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
  const view = useAtomValue(calendarViewAtom);
  const chosenCount = useAtomValue(visibleDaysCountAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const showAgenda = useSetAtom(showAgendaAtom);
  const showMonth = useSetAtom(showMonthAtom);
  const shownCount = useAtomValue(visibleDaysAtom).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-1.5" size="lg" variant="ghost">
          {
            { agenda: "Agenda", days: viewName(shownCount), month: "Month" }[
              view
            ]
          }
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup
          onValueChange={(value) => {
            if (value === AGENDA) {
              showAgenda();
            } else if (value === MONTH) {
              showMonth();
            } else {
              chooseDayCount(Number(value));
            }
          }}
          value={view === "days" ? String(chosenCount) : view}
        >
          {DAY_COUNTS.map((count) => (
            <DropdownMenuRadioItem key={count} value={String(count)}>
              {viewName(count)}
              {/* The keys that pick it (calendar-hotkeys.tsx); 7 also picks the week. */}
              <Kbd className="ml-auto">{count === WEEK_DAYS ? "W" : count}</Kbd>
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuRadioItem value={AGENDA}>
            Agenda
            <Kbd className="ml-auto">A</Kbd>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value={MONTH}>
            Month
            <Kbd className="ml-auto">M</Kbd>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
