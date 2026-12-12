"use client";

import { eventWindowsAtom } from "@kompose/state/atoms/current-date";
import { resolvedVisibleCalendarIdsAtom } from "@kompose/state/atoms/google-data";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { Agenda } from "@/components/calendar/agenda";
import { DaysView } from "@/components/calendar/days-view";
import { RecurringDeleteDialog } from "@/components/calendar/events/recurring-delete-dialog";
import { GoogleAccountsDropdown } from "@/components/calendar/google-accounts-dropdown";
import { MonthView } from "@/components/calendar/month-view";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  agendaStartAtom,
  calendarRangeAtom,
  calendarViewAtom,
  goToTodayAtom,
  moveCalendarAtom,
  selectedDateAtom,
} from "@/state/calendar-navigation";

export default function Page() {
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
      <RecurringDeleteDialog />
    </div>
  );
}

function DashboardCalendarToolbar() {
  const view = useAtomValue(calendarViewAtom);
  const requestEvent = useRequestCreateEvent();
  const goToToday = useSetAtom(goToTodayAtom);
  const move = useSetAtom(moveCalendarAtom);

  return (
    <header className="bg-background @container z-10 flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2">
      {/* Keeps the date title beside the arrows that change it when the toolbar wraps. */}
      <div className="flex min-w-0 items-center gap-1">
        <Button onClick={goToToday} size="lg" variant="outline">
          Today
        </Button>
        {view === "Agenda" ? null : (
          <>
            <Button
              aria-label={view === "Month" ? "Previous month" : "Previous days"}
              className="text-muted-foreground"
              onClick={() => move(-1)}
              size="icon-lg"
              variant="ghost"
            >
              <ChevronLeft />
            </Button>
            <Button
              aria-label={view === "Month" ? "Next month" : "Next days"}
              className="text-muted-foreground"
              onClick={() => move(1)}
              size="icon-lg"
              variant="ghost"
            >
              <ChevronRight />
            </Button>
          </>
        )}
        <DatePopover />
      </div>

      <div className="ml-auto flex items-center">
        <ViewMenu />
        <GoogleAccountsDropdown />
        <Button className="ml-1" onClick={requestEvent} size="lg">
          <Plus />
          <span className="sr-only @2xl:not-sr-only">New event</span>
        </Button>
      </div>
    </header>
  );
}

const views = [1, 2, 3, 4, 5, 6, 7, "Agenda", "Month"] as const;

function viewName(days: number | "Agenda" | "Month") {
  if (typeof days === "string") {
    return days;
  }
  if (days === 7) {
    return "Week";
  }
  return days === 1 ? "Day" : `${days} days`;
}

function ViewMenu() {
  const [view, setView] = useAtom(calendarViewAtom);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className="gap-1.5"
          id="calendar-view"
          size="lg"
          variant="ghost"
        >
          {viewName(view)}
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup value={String(view)}>
          {views.map((days) => (
            <DropdownMenuRadioItem
              key={days}
              onSelect={() => setView(days)}
              value={String(days)}
            >
              {viewName(days)}
              {typeof days === "number" ? (
                <DropdownMenuShortcut>
                  {days === 7 ? "7 / W" : days}
                </DropdownMenuShortcut>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DashboardCalendarGrid() {
  const start = useAtomValue(agendaStartAtom);
  if (useAtomValue(calendarViewAtom) === "Month") {
    return <MonthView />;
  }
  return start ? <Agenda key={start.toString()} start={start} /> : <TimeGrid />;
}
function TimeGrid() {
  const windows = useAtomValue(eventWindowsAtom);
  const visibleGoogleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const { tasksQuery } = useTasks();
  const { events: googleEvents } = useGoogleEvents({
    visibleCalendars: visibleGoogleCalendars,
    windows,
  });

  const tasks = tasksQuery.data ?? [];

  return <DaysView googleEvents={googleEvents} tasks={tasks} />;
}

function CalendarGridPlaceholder() {
  return (
    <div className="bg-background h-full overflow-hidden">
      <div className="flex h-full">
        <div className="w-16 shrink-0 border-r" />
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
  const [currentDate, setCurrentDate] = useAtom(selectedDateAtom);
  const { start, end } = useAtomValue(calendarRangeAtom);
  const [open, setOpen] = useState(false);
  const selectedDate = temporalToPickerDate(currentDate);
  const firstVisibleDate = temporalToPickerDate(start);
  const lastVisibleDate = temporalToPickerDate(end);
  const visibleMonths = monthYearFormat.formatRange(
    firstVisibleDate,
    lastVisibleDate
  );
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
          {/* Narrow toolbars use short month names so the range end stays visible. */}
          <span className="hidden truncate @md:inline" title={visibleMonths}>
            {withMutedYears(
              monthYearFormat.formatRangeToParts(
                firstVisibleDate,
                lastVisibleDate
              )
            )}
          </span>
          <span className="truncate @md:hidden" title={visibleMonths}>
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
