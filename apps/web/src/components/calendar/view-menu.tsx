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
import { dashboardResponsiveLayoutAtom, isPhoneAtom } from "@/state/sidebar";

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
 * window can make fewer than the choice checked in the menu. A phone, which
 * can't be made wider, offers only what fits.
 */
export function ViewMenu() {
  const view = useAtomValue(calendarViewAtom);
  const chosenCount = useAtomValue(visibleDaysCountAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const showAgenda = useSetAtom(showAgendaAtom);
  const showMonth = useSetAtom(showMonthAtom);
  const shownCount = useAtomValue(visibleDaysAtom).length;
  const isPhone = useAtomValue(isPhoneAtom);
  const { maxDaysForCurrentLayout } = useAtomValue(
    dashboardResponsiveLayoutAtom
  );
  const checkedCount = isPhone ? shownCount : chosenCount;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-1.5" size="lg" variant="ghost">
          {
            { agenda: "Agenda", days: viewName(shownCount), month: "Month" }[
              view
            ]
          }
          <ChevronDown className="text-muted-foreground hidden size-3.5 @md:block" />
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
          value={view === "days" ? String(checkedCount) : view}
        >
          {DAY_COUNTS.filter(
            (count) => !isPhone || count <= maxDaysForCurrentLayout
          ).map((count) => (
            <DropdownMenuRadioItem key={count} value={String(count)}>
              {viewName(count)}
              {/* The keys that pick it (calendar-hotkeys.tsx); 7 also picks the week. */}
              <Kbd className="ml-auto">{count === WEEK_DAYS ? "W" : count}</Kbd>
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuSeparator />
          {/* No keys, as on the iPad. */}
          <DropdownMenuRadioItem value={AGENDA}>Agenda</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value={MONTH}>Month</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
