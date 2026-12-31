import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { createFileRoute } from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useLayoutEffect, useState } from "react";
import { AgendaView } from "@/components/calendar/agenda-view";
import { DaysView } from "@/components/calendar/days-view";
import { GoogleAccountsDropdown } from "@/components/calendar/google-accounts-dropdown";
import { MonthView } from "@/components/calendar/month-view";
import { NextEvent } from "@/components/calendar/next-event";
import { ViewMenu } from "@/components/calendar/view-menu";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import { authClient } from "@/lib/auth-client";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import {
  calendarViewAtom,
  goToTodayAtom,
  openLinkedDayAtom,
  titleDaysAtom,
  turnPageAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";

export const Route = createFileRoute("/_app/dashboard/")({
  component: CalendarPage,
});

function CalendarPage() {
  const { date } = Route.useSearch();
  const navigate = Route.useNavigate();
  const openLinkedDay = useSetAtom(openLinkedDayAtom);
  // The hours open at now, unless a link has already taken them to another day.
  const [showsGrid, setShowsGrid] = useState(date === undefined);
  useLayoutEffect(() => {
    if (date === undefined) {
      return;
    }
    openLinkedDay([date]);
    // oxlint-disable-next-line react/set-state-in-effect -- The grid waits for the day
    setShowsGrid(true);
  }, [date, openLinkedDay]);
  // Not before the sign-in is known: signed out, the day goes along to /login.
  const isSignedIn = Boolean(authClient.useSession().data);
  useLayoutEffect(() => {
    if (isSignedIn && date !== undefined) {
      void navigate({ replace: true, search: {} });
    }
  }, [date, isSignedIn, navigate]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DashboardCalendarToolbar />

      <main className="min-h-0 flex-1">
        {showsGrid ? <DashboardCalendarGrid /> : null}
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

  return (
    <header
      className="bg-background @container z-10 flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b px-3 py-1.75"
      data-desktop-drag-region
    >
      {/* Keeps the date title beside the arrows that change it when the toolbar wraps. */}
      <div className="flex min-w-0 items-center gap-1">
        <Button onClick={goToToday} size="lg" variant="outline">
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

      <NextEvent />

      <div className="ml-auto flex items-center">
        <ViewMenu />
        <GoogleAccountsDropdown />
        <Button
          className="ml-1"
          onClick={requestEvent}
          size="lg"
          variant="outline"
        >
          <Plus />
          <span className="sr-only @2xl:not-sr-only">New event</span>
        </Button>
      </div>
    </header>
  );
}

function DashboardCalendarGrid() {
  const view = useAtomValue(calendarViewAtom);
  return {
    agenda: <AgendaView />,
    days: <DaysView />,
    month: <MonthView />,
  }[view];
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
      // oxlint-disable-next-line react/no-array-index-key -- parts never reorder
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
  // react-day-picker's dropdown stops at the end of the current year by default.
  const thisYear = todayPlainDate().year;
  const startMonth = new Date(thisYear - PICKER_YEAR_SPAN, 0);
  const endMonth = new Date(thisYear + PICKER_YEAR_SPAN, 11);

  const handleDateSelect = useCallback(
    (date: Date) => {
      setCurrentDate(pickerDateToTemporal(date));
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
      <PopoverContent className="w-auto p-0" data-over-page>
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
