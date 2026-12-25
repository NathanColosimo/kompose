"use client";

import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useState } from "react";
import { UserMenu } from "@/components/app-header";
import { AgendaView } from "@/components/calendar/agenda-view";
import { DaysView } from "@/components/calendar/days-view";
import { RecurringDeleteDialog } from "@/components/calendar/events/recurring-delete-dialog";
import { GoogleAccountsDropdown } from "@/components/calendar/google-accounts-dropdown";
import { MonthView } from "@/components/calendar/month-view";
import { ViewMenu } from "@/components/calendar/view-menu";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import {
  calendarViewAtom,
  goToTodayAtom,
  openLinkedDayAtom,
  titleDaysAtom,
  turnPageAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";

export default function Page() {
  const search = useSearchParams();
  const openLinkedDay = useSetAtom(openLinkedDayAtom);
  useLayoutEffect(() => {
    if (!search.has("date")) {
      return;
    }
    openLinkedDay(search.getAll("date"));
    const url = new URL(window.location.href);
    url.searchParams.delete("date");
    window.history.replaceState(null, "", url);
  }, [search, openLinkedDay]);
  const [hydrated, setHydrated] = useState(false);

  useMountEffect(() => {
    setHydrated(true);
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DashboardCalendarToolbar />

      <main className="min-h-0 flex-1">
        {hydrated ? <DashboardCalendarGrid /> : <CalendarGridPlaceholder />}
      </main>
    </div>
  );
}

/** What ‹ and › turn: a month, or by the number of days shown. */
function pageUnit(view: string, count: number) {
  if (view === "month") {
    return "month";
  }
  if (count === 1) {
    return "day";
  }
  return count === WEEK_DAYS ? "week" : "days";
}

function DashboardCalendarToolbar() {
  const requestEvent = useRequestCreateEvent();
  const goToToday = useSetAtom(goToTodayAtom);
  const turnPage = useSetAtom(turnPageAtom);
  const view = useAtomValue(calendarViewAtom);
  const unit = pageUnit(view, useAtomValue(visibleDaysAtom).length);
  // The agenda scrolls through its days and has no pages, as on the iPad.
  const hasPages = view !== "agenda";
  const today = useAtomValue(todayPlainDateAtom);
  const showsToday = useAtomValue(titleDaysAtom).some((day) =>
    day.equals(today)
  );

  return (
    <header className="bg-background phone:px-2 phone:py-1.5 [&_:is(a,button)]:tap-row @container z-10 flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2">
      {/* Keeps the date title beside the arrows that change it when the toolbar
          wraps. On a phone the title shortens first, so the grid under it
          doesn't move as Today comes and goes. */}
      <div className="phone:min-w-33 phone:flex-1 phone:gap-0 flex min-w-0 items-center gap-1">
        <Button
          className="phone:hidden"
          onClick={goToToday}
          size="lg"
          variant="outline"
        >
          Today
        </Button>
        {hasPages ? (
          <>
            <Button
              aria-label={`Previous ${unit}`}
              className="text-muted-foreground"
              onClick={() => turnPage(-1)}
              size="icon-lg"
              variant="ghost"
            >
              <ChevronLeft />
            </Button>
            <Button
              aria-label={`Next ${unit}`}
              className="text-muted-foreground"
              onClick={() => turnPage(1)}
              size="icon-lg"
              variant="ghost"
            >
              <ChevronRight />
            </Button>
          </>
        ) : null}
        <DatePopover />
      </div>

      <div className="ml-auto flex flex-wrap items-center justify-end">
        {/* On a phone it comes and goes, so it stands where that doesn't
            move the arrows. */}
        {showsToday ? null : (
          <Button
            aria-label="Today"
            className="phone:inline-flex hidden"
            onClick={goToToday}
            size="lg"
            variant="outline"
          >
            {/* Under 375px the day alone, so "Dec – Jan" fits beside it. */}
            <span className="@max-[359px]:hidden">Today</span>
            <span className="hidden @max-[359px]:inline">{today.day}</span>
          </Button>
        )}
        <ViewMenu />
        <GoogleAccountsDropdown />
        <Button className="phone:hidden ml-1" onClick={requestEvent} size="lg">
          <Plus />
          <span className="sr-only @2xl:not-sr-only">New event</span>
        </Button>
        <div className="phone:block desktop-app:hidden hidden">
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

function DashboardCalendarGrid() {
  const view = useAtomValue(calendarViewAtom);
  return (
    <>
      {
        {
          agenda: <AgendaView />,
          days: <DaysView />,
          month: <MonthView />,
        }[view]
      }
      {/* Deleting a repeating event asks which ones, from either view. */}
      <RecurringDeleteDialog />
    </>
  );
}

function CalendarGridPlaceholder() {
  return (
    <div className="bg-background h-full overflow-hidden">
      <div className="flex h-full">
        <div className="phone:w-12 w-16 shrink-0 border-r" />
        <div className="flex-1">
          <div className="grid h-full grid-rows-[auto_1fr]">
            <div className="h-12 border-b" />
            <div
              className="h-full"
              style={{
                backgroundImage:
                  "linear-gradient(to bottom, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px), linear-gradient(to right, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px)",
                backgroundPosition: "0 0, 0 0",
                backgroundSize: "100% 80px, 160px 100%",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Formats a range as "November 2026", or "October – November 2026" across months. */
const monthYearFormat = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});
const shortMonthYearFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  year: "numeric",
});

/** The month range with each year in a quieter color, as "November 2026". */
function withMutedYears(parts: Intl.DateTimeRangeFormatPart[]) {
  return parts.map((part, index) =>
    part.type === "year" ? (
      // Parts never reorder, so the index is a stable key.
      // biome-ignore lint/suspicious/noArrayIndexKey: see above
      <span className="text-muted-foreground font-normal" key={index}>
        {part.value}
      </span>
    ) : (
      part.value
    )
  );
}

/** How many years before and after today the date picker's year dropdown spans. */
const PICKER_YEAR_SPAN = 100;

function DatePopover() {
  const [currentDate, setCurrentDate] = useAtom(currentDateAtom);
  const titleDays = useAtomValue(titleDaysAtom);
  const [open, setOpen] = useState(false);

  const selectedDate = temporalToPickerDate(currentDate);
  const firstVisibleDate = temporalToPickerDate(titleDays[0] ?? currentDate);
  const lastVisibleDate = temporalToPickerDate(titleDays.at(-1) ?? currentDate);
  const visibleMonths = monthYearFormat.formatRange(
    firstVisibleDate,
    lastVisibleDate
  );
  const isOneMonth = firstVisibleDate.getMonth() === lastVisibleDate.getMonth();
  // react-day-picker's dropdown stops at the end of the current year by default.
  const thisYear = todayPlainDate().year;
  const startMonth = new Date(thisYear - PICKER_YEAR_SPAN, 0);
  const endMonth = new Date(thisYear + PICKER_YEAR_SPAN, 11);

  const handleDateSelect = useCallback(
    (date: Date | undefined) => {
      if (date) {
        setCurrentDate(pickerDateToTemporal(date));
      }
      setOpen(false);
    },
    [setCurrentDate]
  );

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          className="min-w-0 shrink gap-1.5 px-2 text-base font-medium"
          size="lg"
          variant="ghost"
        >
          {/* Two months are short, or a notice in the toolbar would cover the
              second (ui/sonner.tsx). In a narrow toolbar one is, too. */}
          <span
            className={cn("hidden truncate", isOneMonth && "@md:inline")}
            title={visibleMonths}
          >
            {withMutedYears(
              monthYearFormat.formatRangeToParts(
                firstVisibleDate,
                lastVisibleDate
              )
            )}
          </span>
          <span
            className={cn(
              "phone:@max-md:[&>span]:sr-only truncate",
              isOneMonth && "@md:hidden"
            )}
            title={visibleMonths}
          >
            {withMutedYears(
              shortMonthYearFormat.formatRangeToParts(
                firstVisibleDate,
                lastVisibleDate
              )
            )}
          </span>
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <Calendar
          captionLayout="dropdown"
          defaultMonth={selectedDate}
          endMonth={endMonth}
          mode="single"
          onSelect={handleDateSelect}
          required
          selected={selectedDate}
          startMonth={startMonth}
        />
      </PopoverContent>
    </Popover>
  );
}
