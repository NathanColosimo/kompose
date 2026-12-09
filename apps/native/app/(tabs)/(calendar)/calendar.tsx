import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type { RecurrenceScope } from "@kompose/google-cal/schema";
import {
  currentDateAtom,
  dayFocusAtom,
  eventWindowsAtom,
  mobileHourHeightAtom,
  timezoneAtom,
  todayPlainDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import {
  DAY_DATA_QUERY_KEY,
  dayMetricsByDayAtom,
  sleepsAtom,
  workoutsAtom,
} from "@kompose/state/atoms/day-data";
import {
  googleCalendarsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  getGoogleEventsByCalendarQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  nearestSlotMinutes,
  todayPlainDate,
} from "@kompose/state/temporal-utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  router as appRouter,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import type {
  NavigationProp,
  NavigationState,
  ParamListBase,
} from "expo-router/react-navigation";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import type { ReactElement } from "react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  FlatList,
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import {
  ActionSheetIOS,
  RefreshControl,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedRef,
  useSharedValue,
} from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { Agenda, useAgendaDays } from "@/components/calendar/agenda";
import {
  allDayLayout,
  allDayRowHeight,
} from "@/components/calendar/all-day-bars";
import { AllDayRow } from "@/components/calendar/all-day-row";
import type { BlockChange } from "@/components/calendar/block-drag";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "@/components/calendar/calendar-blocks";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import { useCalendarsMenu } from "@/components/calendar/calendars-menu";
import { CarryLayer } from "@/components/calendar/carry-layer";
import {
  DayColumn,
  DayHeader,
  dayHeaderRowHeight,
  HOURS,
  hasDayStats,
} from "@/components/calendar/day-column";
import type {
  AllDayItem,
  AllDayTask,
  ByDay,
  GoogleEventSource,
  PositionedWorkout,
  TaskSegment,
} from "@/components/calendar/day-items";
import {
  googleEventsByDay,
  sleepSegmentsByDay,
  tasksByDay,
  workoutSegmentsByDay,
} from "@/components/calendar/day-items";
import {
  DayStripRow,
  dayCapacity,
  TIME_GUTTER_WIDTH_PT,
  useDayCapacity,
  useDayPager,
  useStripRowHeight,
} from "@/components/calendar/day-strip";
import {
  blockDraggingAtom,
  DragSessionContext,
  useDragSession,
} from "@/components/calendar/drag-session";
import { taskDropFields } from "@/components/calendar/drop-saves";
import type { EventComposerHandle } from "@/components/calendar/event-composer";
import { EventComposer } from "@/components/calendar/event-composer";
import { useEventDrag } from "@/components/calendar/event-drag";
import {
  firstScrollTop,
  HOUR_LABEL_CLEARANCE_PX,
} from "@/components/calendar/first-scroll";
import { MonthView, useMonthWindows } from "@/components/calendar/month-view";
import { SlotChooser } from "@/components/calendar/slot-chooser";
import { TimeGrid } from "@/components/calendar/time-grid";
import type { TodayWay } from "@/components/calendar/today-button";
import { TodayButton } from "@/components/calendar/today-button";
import { visibleMonthsTitle } from "@/components/calendar/visible-months";
import { TabTitle, useHasWindowControls } from "@/components/tab-title";
import { Text } from "@/components/ui/text";
import { useBarPopovers } from "@/components/workspace/bar-popover";
import {
  dayCountTitle,
  useRunShortcut,
  useShortcutStates,
  useShortcuts,
} from "@/components/workspace/shortcuts";
import {
  useDropGrid,
  usePlacedTask,
  useSidebarDrop,
} from "@/components/workspace/task-drag";
import {
  SettledButtons,
  SidebarToggle,
  useWorkspacePane,
} from "@/components/workspace/workspace";
import { useColor } from "@/hooks/use-color";
import {
  draftFromEvent,
  eventEditorDraftAtom,
  useNewEventCalendar,
} from "@/hooks/use-event-editor";
import { useColorScheme } from "@/lib/color-scheme-context";
import {
  calendarBarHeightAtom,
  useCarriedAcrossLayouts,
  useIsWorkspace,
  usePaneSize,
  useWorkspaceRole,
} from "@/lib/layout";
import { askDeleteEvent, askDeleteTask, askScope } from "@/lib/scope-alert";

/** A day with nothing on it, the same list each time so its column isn't drawn again. */
const NO_ITEMS: never[] = [];
/**
 * A workspace calendar narrower than this has a compact header: the whole
 * header (about 600 pt) doesn't fit beside both the sidebar and the
 * inspector (584 pt), and iOS folds its last buttons into one "•••".
 */
const NARROW_PANE_WIDTH = 640;
/**
 * From this wide, the workspace's bar names the view shown in a button of
 * its own, which lists the views, as Apple's Calendar shows them in its
 * bar; narrower, they are in the ⋯ menu.
 */
const VIEW_BUTTON_PANE_WIDTH = 800;

/**
 * In the workspace the grid's hours share out its height, until pinched:
 * an upright iPad shows 7 AM to 11 PM in taller hours, rather than the
 * small hours above them, and nothing changes where an hour is already
 * as tall as the phone's (an iPad on its side). A pinch sets the height
 * until the app is closed.
 */
const workspaceHourHeightAtom = atom<number | null>(null);
const FITTED_HOURS = 16;
/** The pane's height above the grid: its header, the days and the all-day row. */
const ABOVE_GRID_PT = 170;
const DEFAULT_HOUR_HEIGHT_PT = 60;
const MAX_FITTED_HOUR_HEIGHT_PT = 90;

function fittedHourHeight(paneHeight: number) {
  return Math.round(
    Math.min(
      MAX_FITTED_HOUR_HEIGHT_PT,
      Math.max(
        DEFAULT_HOUR_HEIGHT_PT,
        (paneHeight - ABOVE_GRID_PT) / FITTED_HOURS
      )
    )
  );
}

/**
 * In the workspace, the time zone the grid's hours are in ("EST",
 * "GMT+1"), above the hours, as on the web. The phone's corner stays
 * empty.
 */
function ZoneLabel({
  day,
  timeZone,
}: {
  day: Temporal.PlainDate;
  timeZone: string;
}) {
  const isWorkspace = useIsWorkspace();
  if (!isWorkspace) {
    return null;
  }
  // The zone's name at noon on the first day shown, so a page across a
  // clock change names the zone of the days in view.
  const noon = day.toZonedDateTime({ plainTime: "12:00", timeZone });
  const label =
    new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: "short" })
      .formatToParts(noon.epochMilliseconds)
      .find((part) => part.type === "timeZoneName")?.value ?? "";
  return (
    <Text
      accessibilityLabel={`Times in ${timeZone}`}
      adjustsFontSizeToFit
      className="text-muted-foreground text-[10px]"
      maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

/** The grid's hour height: the phone's, or the workspace's (`fittedHourHeight` until pinched). */
function useHourHeight() {
  const isWorkspace = useIsWorkspace();
  const paneHeight = usePaneSize().height;
  const [phone, setPhone] = useAtom(mobileHourHeightAtom);
  const [pinched, setPinched] = useAtom(workspaceHourHeightAtom);
  return isWorkspace
    ? ([pinched ?? fittedHourHeight(paneHeight), setPinched] as const)
    : ([phone, setPhone] as const);
}

function formatHourLabel(hour: number): string {
  const time = new Temporal.PlainTime(hour, 0);
  return time.toLocaleString(undefined, { hour: "numeric" });
}

function slotTime(minutes: number): Temporal.PlainTime {
  return Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
}

/** A slot such as "Saturday, Nov 7 at 11:30 AM" (the locale's wording). */
function formatSlot(
  day: Temporal.PlainDate,
  minutes: number,
  timeZone: string
): string {
  return day
    .toZonedDateTime({ plainTime: slotTime(minutes), timeZone })
    .toLocaleString(undefined, {
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "short",
      weekday: "long",
    });
}

/** The day counts a wide pane's view menu offers. */
const WIDE_DAY_COUNTS = [1, 3, 5, 7];

/** A phone offers one to three days; a wider pane up to a week, as fit. */
function dayCountsFitting(capacity: number) {
  return capacity <= 3
    ? [1, 2, 3]
    : WIDE_DAY_COUNTS.filter((days) => days <= capacity);
}

/**
 * The day counts the view menu lists: `choices`, and the count shown when
 * it isn't one of them (fewer fit than were picked, or one picked with ⌘
 * and a number), so the menu always marks what is on screen.
 */
function dayCountsOffered(choices: number[], shown: number) {
  return choices.includes(shown)
    ? choices
    : [...choices, shown].sort((a, b) => a - b);
}

/** In the workspace in title case, as the menu bar's View menu names them. */
function dayCountLabel(days: number, isWorkspace: boolean) {
  const title = dayCountTitle(days);
  return isWorkspace ? title : title.replace("Day", "day");
}

/**
 * The next half hour, in minutes from midnight: where a new item starts
 * when no slot was tapped. 11:30 PM at the latest, the day's last slot.
 */
function nextHalfHourMinutes(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return Math.min(
    Math.ceil((now.hour * 60 + now.minute) / 30) * 30,
    23 * 60 + 30
  );
}

/**
 * Scrolls the grid, with `scrollTo`, for a timed event's block to show
 * whole with an hour above it, unless it shows already. One that goes past
 * midnight shows to the end of the day.
 */
function scrollToShow(
  event: EventDraft,
  grid: { hourHeight: number; scrollTop: number; viewportHeight: number },
  scrollTo: (y: number) => void
) {
  if (!(event.startTime && event.endTime)) {
    return;
  }
  const at = (time: Temporal.PlainTime) =>
    (time.hour + time.minute / 60) * grid.hourHeight;
  const top = at(event.startTime);
  const bottom = event.endDate.equals(event.startDate)
    ? at(event.endTime)
    : 24 * grid.hourHeight;
  if (top < grid.scrollTop || bottom > grid.scrollTop + grid.viewportHeight) {
    scrollTo(Math.max(0, top - grid.hourHeight));
  }
}

/**
 * The first and last days in view: the `count` days on the grid from
 * `first`, the picked day in the Month view, and in the agenda the days
 * with a row on screen.
 */
function daysInView({
  agenda,
  count,
  first,
  view,
}: {
  agenda: { first: Temporal.PlainDate; last: Temporal.PlainDate };
  count: number;
  first: Temporal.PlainDate;
  view: "days" | "agenda" | "month";
}) {
  if (view === "agenda") {
    return agenda;
  }
  return {
    first,
    last: first.add({ days: (view === "month" ? 1 : count) - 1 }),
  };
}

/** The day + puts a new event on: today when it is in view, else the first day in view. */
function plusDay(
  today: Temporal.PlainDate,
  shown: { first: Temporal.PlainDate; last: Temporal.PlainDate }
): Temporal.PlainDate {
  return isWithin(today, shown) ? today : shown.first;
}

/** Whether `day` is from `first` to `last`. */
function isWithin(
  day: Temporal.PlainDate,
  { first, last }: { first: Temporal.PlainDate; last: Temporal.PlainDate }
): boolean {
  return (
    Temporal.PlainDate.compare(first, day) <= 0 &&
    Temporal.PlainDate.compare(day, last) <= 0
  );
}

/**
 * A scroll offset taken at one hour height, at another: the same hour at
 * the top, with its label as clear of the top as before.
 */
function rescaledScrollTop(scrollTop: number, from: number, to: number) {
  return (
    ((scrollTop + HOUR_LABEL_CLEARANCE_PX) * to) / from -
    HOUR_LABEL_CLEARANCE_PX
  );
}

/** The day a link's `date` names (YYYY-MM-DD), or null when it isn't one. */
function plainDateFromLink(date: string): Temporal.PlainDate | null {
  try {
    return Temporal.PlainDate.from(date);
  } catch {
    return null;
  }
}

/**
 * Which way today is from the `count` days from `first`, or from their
 * month in the Month view. Null while today is among them.
 */
function wayToToday({
  count,
  first,
  isMonth,
  today,
}: {
  count: number;
  first: Temporal.PlainDate;
  isMonth: boolean;
  today: Temporal.PlainDate;
}): TodayWay | null {
  if (isMonth) {
    const months = Temporal.PlainYearMonth.compare(
      today.toPlainYearMonth(),
      first.toPlainYearMonth()
    );
    if (months === 0) {
      return null;
    }
    return months < 0 ? "left" : "right";
  }
  const days = first.until(today).days;
  if (days < 0) {
    return "left";
  }
  return days >= count ? "right" : null;
}

/** The tabs' navigator, which says when a tab is tapped. */
type TabsNavigation = NavigationProp<
  ParamListBase,
  string,
  undefined,
  NavigationState,
  object,
  { tabPress: { data: unknown } }
>;

/**
 * The workspace header's own buttons: Today, ‹ and › before the title, as
 * on the web, and Search and New event after it. Beside the inspector in a
 * narrow window only ‹ › and More stay in the bar, Today, Search and New
 * event move into More's menu, and the month is short ("Dec 2026"), so
 * iOS doesn't fold the whole bar into one menu. Handlers are made once: the
 * bar keeps the one it was first drawn with.
 */
function useHeaderItems({
  createEvent,
  goToToday,
  turn,
  view,
}: {
  createEvent: () => void;
  goToToday: () => void;
  turn: (pages: 1 | -1) => void;
  view: CalendarView;
}) {
  const runShortcut = useRunShortcut();
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const popovers = useBarPopovers();
  const calendarsMenu = useCalendarsMenu();
  const openSearch = () => {
    if (isWorkspaceMain) {
      runShortcut("palette");
    } else {
      appRouter.push("/search");
    }
  };
  const latest = useRef({ createEvent, goToToday, openSearch, turn });
  latest.current = { createEvent, goToToday, openSearch, turn };
  const [press] = useState(() => ({
    newEvent: () => latest.current.createEvent(),
    next: () => latest.current.turn(1),
    previous: () => latest.current.turn(-1),
    // In the workspace, the command palette, as the web header's search: it
    // finds events, tasks, lists and commands.
    search: () => latest.current.openSearch(),
    today: () => latest.current.goToToday(),
  }));
  const paneWidth = usePaneSize().width;
  const narrow = isWorkspaceMain && paneWidth < NARROW_PANE_WIDTH;
  const unit = view === "month" ? "month" : "days";
  const paging =
    view === "agenda"
      ? []
      : [
          <Stack.Toolbar.Button
            accessibilityLabel={`Previous ${unit}`}
            icon="chevron.left"
            key="previous"
            onPress={press.previous}
          />,
          <Stack.Toolbar.Button
            accessibilityLabel={`Next ${unit}`}
            icon="chevron.right"
            key="next"
            onPress={press.next}
          />,
        ];
  const search = (
    <Stack.Toolbar.Button
      accessibilityLabel="Search"
      icon="magnifyingglass"
      key="search"
      onPress={press.search}
    />
  );
  const add = (
    <Stack.Toolbar.Button
      accessibilityLabel="New event"
      icon="plus"
      key="add"
      onPress={press.newEvent}
    />
  );
  // The workspace's own button for the calendars shown, as the web's
  // header has; the phone has them in the ⋯ menu only.
  const calendars = (
    <Stack.Toolbar.Button
      accessibilityLabel="Calendars"
      icon="calendar.badge.checkmark"
      key="calendars"
      onPress={popovers.calendars}
    />
  );
  // The ⋯ menu's: in the workspace they open in a popover under ⋯; the
  // phone's are a menu of their own there.
  const calendarsInMenu = isWorkspaceMain ? (
    <Stack.Toolbar.MenuAction
      icon="calendar.badge.checkmark"
      onPress={popovers.moreCalendars}
    >
      Calendars…
    </Stack.Toolbar.MenuAction>
  ) : (
    calendarsMenu
  );
  if (!narrow) {
    const hasViewButton =
      isWorkspaceMain && paneWidth >= VIEW_BUTTON_PANE_WIDTH;
    return {
      add: [add],
      // The view's button, with its word, takes about two.
      barButtons: (isWorkspaceMain ? 4 : 3) + (hasViewButton ? 2 : 0),
      calendarsInMenu,
      hasViewButton,
      leading: [
        <Stack.Toolbar.Button key="today" onPress={press.today}>
          Today
        </Stack.Toolbar.Button>,
        ...paging,
      ],
      menu: [],
      narrow,
      beforeMenu: isWorkspaceMain ? [calendars, search] : [search],
      popovers,
    };
  }
  return {
    add: [],
    barButtons: 1,
    calendarsInMenu,
    leading: paging,
    hasViewButton: false,
    menu: [
      <Stack.Toolbar.Menu inline key="narrow">
        <Stack.Toolbar.MenuAction
          icon="calendar.day.timeline.left"
          onPress={press.today}
        >
          Today
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction icon="magnifyingglass" onPress={press.search}>
          Search
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction icon="plus" onPress={press.newEvent}>
          New Event
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>,
    ],
    narrow,
    beforeMenu: [],
    popovers,
  };
}

type CalendarView = "days" | "agenda" | "month";

/**
 * The calendar's view. Held outside the screen, so a window resized across
 * the workspace's width, which draws the screen again, keeps it. Kept until
 * the app is closed.
 */
const calendarViewAtom = atom<CalendarView>("days");

/**
 * The months on screen; short ("Dec 2026") in a narrow pane, and only the
 * month ("Dec") beside an iPad window's controls, where the title starts
 * clear of them opened (`TabTitle`) and three buttons follow it. In the
 * workspace a tap on it picks a date, as the web's title does.
 */
function CalendarTitle({
  barButtons,
  count,
  first,
  leading,
  narrow,
  onPickDate,
}: {
  barButtons: number;
  count: number;
  first: Temporal.PlainDate;
  leading: ReactElement[];
  narrow: boolean;
  onPickDate: (event: GestureResponderEvent) => void;
}) {
  const hasWindowControls = useHasWindowControls();
  const isWorkspaceMain = useWorkspaceRole() === "main";
  let month: "long" | "short" | "shortNoYear" = narrow ? "short" : "long";
  if (hasWindowControls) {
    month = "shortNoYear";
  }
  return (
    <TabTitle
      buttons={barButtons}
      leading={leading}
      onPress={isWorkspaceMain ? onPickDate : undefined}
    >
      {visibleMonthsTitle(first, count, undefined, month)}
    </TabTitle>
  );
}

/**
 * A count of days chosen from the keyboard or the menu bar that fits only
 * with the sidebar hidden hides it, so Week shows a week: upright on a
 * 13-inch iPad, five days fit beside the sidebar.
 */
function useRoomForDays() {
  const pane = useWorkspacePane();
  const capacity = useDayCapacity();
  const windowWidth = useWindowDimensions().width;
  return (days: number) => {
    if (
      pane?.role === "main" &&
      pane.sidebarShown &&
      !pane.sidebarOver &&
      days > capacity &&
      days <= dayCapacity(windowWidth)
    ) {
      pane.toggleSidebar();
    }
  };
}

/** The menu bar's View menu marks the view shown. */
function useViewMenuChecks(view: CalendarView, count: number) {
  useShortcutStates({
    agenda: { checked: view === "agenda" },
    ...Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((days) => [
        `days-${days}`,
        { checked: view === "days" && count === days },
      ])
    ),
    month: { checked: view === "month" },
  });
}

/** Tells the workspace how tall the calendar's bar is (`calendarBarHeightAtom`). */
function ReportBarHeight() {
  const height = useHeaderHeight();
  const setHeight = useSetAtom(calendarBarHeightAtom);
  useEffect(() => setHeight(height), [height, setHeight]);
  return null;
}

/**
 * In the workspace a day's header shows the day alone, and the lone day's
 * header goes back to the days it was picked from (`DayHeader`'s
 * `onFocus`): a busy day's blocks read at the column's full width. The
 * focus (`dayFocusAtom`) is held in memory, not as the chosen count, and a
 * count chosen ends it. The phone's layout has no way back, so a window
 * narrowed to it drops the focus.
 */
function useDayFocus({
  first,
  onFocus,
  shown,
}: {
  /** The first day shown. */
  first: Temporal.PlainDate;
  onFocus: () => void;
  /** The days shown. */
  shown: number;
}) {
  const isWorkspace = useIsWorkspace();
  const setCurrentDate = useSetAtom(currentDateAtom);
  const [from, setFrom] = useAtom(dayFocusAtom);
  useEffect(() => {
    if (!isWorkspace) {
      setFrom(null);
    }
  }, [isWorkspace, setFrom]);
  const focus = useCallback(
    (day: Temporal.PlainDate) => {
      onFocus();
      if (from === null) {
        // The days on screen, not the count chosen: on an iPad mini a
        // chosen week shows five, and the way back said "Week".
        setFrom({ count: shown, first });
        setCurrentDate(day);
        return;
      }
      const fromFirst = from.first.until(day).days;
      setCurrentDate(
        fromFirst >= 0 && fromFirst < from.count ? from.first : day
      );
      setFrom(null);
    },
    [first, from, onFocus, setCurrentDate, setFrom, shown]
  );
  const canFocus = isWorkspace && (shown > 1 || from !== null);
  return {
    back: from ? dayCountLabel(from.count, true) : undefined,
    onFocus: canFocus ? focus : undefined,
  };
}

/**
 * The calendar's views, each marked when shown: in a button of the bar's
 * own named for the one shown (`hasButton`), or in the ⋯ menu.
 */
function useViewChoices({
  choices,
  count,
  hasButton,
  show,
}: {
  choices: number[];
  count: number;
  hasButton: boolean;
  /** What each choice does, as its shortcut does. */
  show: { agenda: () => void; days: (days: number) => void; month: () => void };
}) {
  const isWorkspace = useIsWorkspace();
  const view = useAtomValue(calendarViewAtom);
  // An array: the toolbar reads a menu's own children, not a fragment's.
  const items = [
    ...dayCountsOffered(choices, count).map((days) => (
      <Stack.Toolbar.MenuAction
        isOn={view === "days" && count === days}
        key={days}
        onPress={() => show.days(days)}
      >
        {dayCountLabel(days, isWorkspace)}
      </Stack.Toolbar.MenuAction>
    )),
    <Stack.Toolbar.MenuAction
      isOn={view === "agenda"}
      key="agenda"
      onPress={show.agenda}
    >
      Agenda
    </Stack.Toolbar.MenuAction>,
    <Stack.Toolbar.MenuAction
      isOn={view === "month"}
      key="month"
      onPress={show.month}
    >
      Month
    </Stack.Toolbar.MenuAction>,
  ];
  const names = {
    agenda: "Agenda",
    days: dayCountLabel(count, true),
    month: "Month",
  };
  return hasButton
    ? {
        button: (
          <Stack.Toolbar.Menu accessibilityLabel="View">
            <Stack.Toolbar.Label>{names[view]}</Stack.Toolbar.Label>
            {items}
          </Stack.Toolbar.Menu>
        ),
        inMenu: null,
      }
    : {
        button: null,
        inMenu: <Stack.Toolbar.Menu inline>{items}</Stack.Toolbar.Menu>,
      };
}

export default function CalendarTab() {
  const { colorScheme, isDarkColorScheme } = useColorScheme();
  const textColor = useColor("text");
  const queryClient = useQueryClient();

  const timeZone = useAtomValue(timezoneAtom);
  const [currentDate, setCurrentDate] = useAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(visibleDaysCountAtom);
  const dayCountChoices = dayCountsFitting(useDayCapacity());
  const gridWindows = useAtomValue(eventWindowsAtom);
  // The agenda takes the grid's place, and lists the days from the current
  // date on.
  const [view, setView] = useAtom(calendarViewAtom);
  const isAgenda = view === "agenda";
  const agendaDays = useAgendaDays(currentDate, timeZone);
  const monthViewWindows = useMonthWindows(currentDate, timeZone);
  const agendaRef = useAnimatedRef<FlatList>();
  const store = useStore();
  // The first and last days with a row on screen in the agenda, and which
  // way today is from them.
  const agendaShownDaysRef = useRef({ first: currentDate, last: currentDate });
  const [agendaTodayWay, setAgendaTodayWay] = useState<TodayWay | null>(null);
  const showAgendaDays = useCallback(
    (first: Temporal.PlainDate, last: Temporal.PlainDate) => {
      agendaShownDaysRef.current = { first, last };
      const { compare } = Temporal.PlainDate;
      const now = todayPlainDate(store.get(timezoneAtom));
      if (compare(now, first) < 0) {
        setAgendaTodayWay("up");
      } else {
        setAgendaTodayWay(compare(now, last) > 0 ? "down" : null);
      }
    },
    [store]
  );

  // Tasks: use the same query source as mutations to avoid stale editor state.
  // The mutation object is new on every render and `mutate` is not; the day
  // columns are redrawn when a handler they take changes.
  const {
    createTask: { mutate: addTask },
    deleteTask: { mutate: removeTask },
    tasksQuery,
    updateTask: { mutate: mutateTask },
  } = useTasks();
  const {
    createEvent: { mutate: addEvent },
    deleteEvent: { mutate: removeEvent },
  } = useGoogleEventMutations();

  const googleCalendars = useAtomValue(googleCalendarsDataAtom);

  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  // The months read follow the view a moment behind it. A view opens on
  // the events the last one had loaded (a day picked in Month is in its
  // months), and the lists for its own months are made after it is drawn.
  const { events: googleEvents } = useGoogleEvents({
    visibleCalendars: visibleCalendarIds,
    windows: useDeferredValue(
      {
        agenda: agendaDays.windows,
        days: gridWindows,
        month: monthViewWindows,
      }[view]
    ),
  });

  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const workouts = useAtomValue(workoutsAtom);
  const sleeps = useAtomValue(sleepsAtom);

  // Everything loaded, by day, so paging to a day only looks it up.
  const { allDay: allDayEventsByDay, timed: timedEventsByDay } = useMemo(
    () => googleEventsByDay(googleEvents, googleCalendars, timeZone),
    [googleCalendars, googleEvents, timeZone]
  );
  // A task dragged over the grid from the sidebar is drawn where it would
  // land, as if scheduled there; only its day's list changes as it moves.
  const placed = usePlacedTask();
  const placedId = placed?.task.id;
  const { allDay: allDayTasksByDay, timed: unplacedSegments } = useMemo(
    () =>
      tasksByDay(
        (tasksQuery.data ?? []).filter((task) => task.id !== placedId),
        timeZone
      ),
    [placedId, tasksQuery.data, timeZone]
  );
  const taskSegments = useMemo(() => {
    if (!placed) {
      return unplacedSegments;
    }
    const moved = {
      ...placed.task,
      startDate: placed.date,
      startTime: placed.time,
    };
    const byDay = new Map(unplacedSegments);
    for (const [day, parts] of tasksByDay([moved], timeZone).timed) {
      byDay.set(day, [...(byDay.get(day) ?? []), ...parts]);
    }
    return byDay;
  }, [placed, timeZone, unplacedSegments]);
  // The all-day row's bars: a day's events, then its tasks with no time.
  const allDayItemsByDay = useMemo(() => {
    const byDay: ByDay<AllDayItem> = new Map(allDayEventsByDay);
    for (const [day, items] of allDayTasksByDay) {
      byDay.set(day, [...(byDay.get(day) ?? []), ...items]);
    }
    return byDay;
  }, [allDayEventsByDay, allDayTasksByDay]);
  const workoutSegments = useMemo(
    () => workoutSegmentsByDay(workouts, timeZone),
    [workouts, timeZone]
  );
  const sleepSegments = useMemo(
    () => sleepSegmentsByDay(sleeps, timeZone),
    [sleeps, timeZone]
  );
  const itemsByDay = useMemo(
    () => ({
      allDay: allDayEventsByDay,
      allDayTasks: allDayTasksByDay,
      tasks: taskSegments,
      timed: timedEventsByDay,
      workouts: workoutSegments,
    }),
    [
      allDayEventsByDay,
      allDayTasksByDay,
      taskSegments,
      timedEventsByDay,
      workoutSegments,
    ]
  );

  const router = useRouter();

  // A link to a day (`/calendar?date=2026-12-02`) shows that day. The date
  // comes from the router, outside React's state; it is taken before the
  // first paint and then cleared, so the same link works twice.
  const { date: linkedDate } = useLocalSearchParams<{ date?: string }>();
  useLayoutEffect(() => {
    if (!linkedDate) {
      return;
    }
    const day = plainDateFromLink(linkedDate);
    if (day) {
      setCurrentDate(day);
    }
    router.setParams({ date: undefined });
  }, [linkedDate, router, setCurrentDate]);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  // The event page is a route of its own; it opens on this draft.
  const openEventEditor = useCallback(
    (draft: EventDraft) => {
      setEventEditorDraft(draft);
      router.push("/event");
    },
    [router, setEventEditorDraft]
  );
  const openEvent = useCallback(
    (source: GoogleEventSource) =>
      openEventEditor(draftFromEvent(source, timeZone)),
    [openEventEditor, timeZone]
  );
  const openWorkout = useCallback(
    (workout: PositionedWorkout) => router.push(`/workout/${workout.id}`),
    [router]
  );

  // New events go to a shown calendar the user can write to; without one,
  // `eventBlockedReason` says why a new event is off.
  const { calendar: defaultCalendar, blockedReason: eventBlockedReason } =
    useNewEventCalendar();
  // A new event is typed in the composer, over the calendar.
  const eventComposer = useRef<EventComposerHandle>(null);
  const openCreateEventAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      setChosenSlot(null);
      eventComposer.current?.open(day, nearestSlotMinutes(minutes));
    },
    []
  );

  const openCreateTaskAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      const snapped = nearestSlotMinutes(minutes);
      router.push({
        params: {
          startDate: day.toString(),
          startTime: slotTime(snapped).toString(),
        },
        pathname: "/task/new",
      });
    },
    [router]
  );

  const openScheduleTaskAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) =>
      router.push({
        params: {
          startDate: day.toString(),
          startTime: slotTime(nearestSlotMinutes(minutes)).toString(),
        },
        pathname: "/schedule-task",
      }),
    [router]
  );

  // VoiceOver's chooser, from a day header: a native action sheet.
  const openCreateChooserAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      const slot = nearestSlotMinutes(minutes);
      ActionSheetIOS.showActionSheetWithOptions(
        {
          cancelButtonIndex: 2,
          disabledButtonIndices: eventBlockedReason ? [0] : [],
          message: eventBlockedReason ?? undefined,
          options: ["New event", "New task", "Cancel"],
          tintColor: textColor,
          title: formatSlot(day, slot, timeZone),
          userInterfaceStyle: colorScheme,
        },
        (choice) => {
          if (choice === 0) {
            openCreateEventAt(day, slot);
          } else if (choice === 1) {
            openCreateTaskAt(day, slot);
          }
        }
      );
    },
    [
      colorScheme,
      eventBlockedReason,
      openCreateEventAt,
      openCreateTaskAt,
      textColor,
      timeZone,
    ]
  );

  // VoiceOver can't tap an empty slot, so each day header offers the create
  // chooser: today at the next half hour, other days at 9 AM.
  const openCreateChooserForDay = useCallback(
    (day: Temporal.PlainDate) =>
      openCreateChooserAt(
        day,
        day.equals(todayPlainDate(timeZone))
          ? nextHalfHourMinutes(timeZone)
          : 9 * 60
      ),
    [openCreateChooserAt, timeZone]
  );

  // From a block's menu, asked first as the pages ask: there is no undo.
  const deleteTask = useCallback(
    (task: TaskSelectDecoded) =>
      askDeleteTask(task, (scope) => removeTask({ id: task.id, scope })),
    [removeTask]
  );
  const deleteEvent = useCallback(
    ({ accountId, calendarId, event }: GoogleEventSource) => {
      const deleteIn = (scope: RecurrenceScope) =>
        removeEvent({
          accountId,
          calendarId,
          eventId: event.id,
          failureMessage: "Couldn't delete the event.",
          scope,
        });
      askDeleteEvent(
        Boolean(event.recurringEventId || event.recurrence?.length),
        deleteIn
      );
    },
    [removeEvent]
  );

  // A block's Duplicate (the workspace's block menu): a copy at the same
  // time, as Apple's Calendar makes, shown at once. An event's copy is a
  // one-off with its own title, notes, place, colour and alerts, and no
  // guests, so no one is invited to it; a task's keeps its tags and links.
  const duplicateEvent = useCallback(
    ({ accountId, calendarId, event }: GoogleEventSource) =>
      addEvent({
        accountId,
        calendarId,
        event: {
          colorId: event.colorId,
          description: event.description,
          end: event.end,
          location: event.location,
          reminders: event.reminders,
          start: event.start,
          summary: event.summary,
        },
        failureMessage: "Couldn't duplicate the event.",
      }),
    [addEvent]
  );
  const duplicateTask = useCallback(
    (task: TaskSelectDecoded) =>
      addTask({
        description: task.description,
        dueDate: task.dueDate,
        durationMinutes: task.durationMinutes,
        isException: false,
        links: task.links,
        recurrence: null,
        seriesMasterId: null,
        startDate: task.startDate,
        startTime: task.startTime,
        status: "todo",
        tagIds: task.tags.map((tag) => tag.id),
        title: task.title,
      }),
    [addTask]
  );

  const toggleTaskDone = useCallback(
    (task: TaskSelectDecoded) =>
      mutateTask({
        id: task.id,
        scope: "this",
        task: { status: task.status === "done" ? "todo" : "done" },
      }),
    [mutateTask]
  );

  // The task or event that is lifted (and the event, whose series loads
  // meanwhile): held, or held and let go where it was, which leaves it up
  // with handles that drag its start and end. `dragging` is while a finger
  // is on it; only the drag then scrolls the grid and turns its pages.
  const [lifted, setLifted] = useState<{
    day: string;
    event: GoogleEventSource | null;
    id: string;
  } | null>(null);
  const [dragging, setDragging] = useAtom(blockDraggingAtom);
  const pager = useDayPager({
    drawn: view === "days",
    enabled: !dragging,
    // A block dragged to another page is still drawn in its own day.
    keptDay: lifted?.day,
  });
  const dragEvent = useEventDrag(lifted?.event ?? null);
  const dragTask = useCallback(
    (
      item: AllDayTask | TaskSegment,
      change: BlockChange,
      putBack: () => void
    ) => {
      const { task } = item;
      const update = {
        id: task.id,
        scope: "this" as const,
        task: taskDropFields(item, change, timeZone),
      };
      // A recurring task's drop waits for its scope, as the editor's save
      // does, with the block back as it was: the answer may be Cancel.
      if (task.seriesMasterId) {
        putBack();
        askScope({
          message: SCOPE_DIALOG_COPY.saveTask.description,
          onPick: (scope) => mutateTask({ ...update, scope }),
          options: TASK_UPDATE_SCOPE_OPTIONS,
          title: SCOPE_DIALOG_COPY.saveTask.title,
        });
        return;
      }
      mutateTask(update, { onError: putBack });
    },
    [mutateTask, timeZone]
  );

  const isWorkspace = useIsWorkspace();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const carryLayerRef = useAnimatedRef<Animated.View>();
  const gridViewportHeight = useSharedValue(0);
  // A pinch's new hour height is laid out in a new grid; see `TimeGrid`.
  const [zooms, setZooms] = useState(0);
  const [hourHeight, setHourHeight] = useHourHeight();

  // Track scroll position so we can restore it after a pull-to-refresh, and
  // start a zoomed grid at its place. It starts at 7 AM, a little above the
  // hour so its whole gutter label shows; in the workspace, at the now line
  // when today is shown and 7 AM's window would leave it out.
  const paneHeight = usePaneSize().height;
  const [firstTop] = useState(() =>
    firstScrollTop({
      days: pager.count,
      first: pager.date,
      hourHeight,
      isWorkspace,
      now: Temporal.Now.zonedDateTimeISO(timeZone),
      viewportHeight: paneHeight - ABOVE_GRID_PT,
    })
  );
  const scrollOffsetRef = useRef(firstTop);
  // The hour height that offset was taken at. A new height (an iPad turned,
  // in the workspace) draws a new grid at the same hour, as a pinch does.
  const offsetHourHeightRef = useRef(hourHeight);
  const initialScrollTop = () =>
    rescaledScrollTop(
      scrollOffsetRef.current,
      offsetHourHeightRef.current,
      hourHeight
    );
  // The same on the UI thread, for what follows the scroll there.
  const gridScrollTop = useSharedValue(scrollOffsetRef.current);
  useLayoutEffect(() => {
    if (offsetHourHeightRef.current === hourHeight) {
      return;
    }
    scrollOffsetRef.current = rescaledScrollTop(
      scrollOffsetRef.current,
      offsetHourHeightRef.current,
      hourHeight
    );
    offsetHourHeightRef.current = hourHeight;
    gridScrollTop.set(scrollOffsetRef.current);
  }, [gridScrollTop, hourHeight]);
  const dragSession = useDragSession({
    active: dragging,
    hourHeight,
    layerRef: carryLayerRef,
    pager,
    scrollRef,
    scrollTop: gridScrollTop,
    sidebar: useSidebarDrop(),
    viewportHeight: gridViewportHeight,
  });
  const zoomTo = (height: number, scrollTop: number) => {
    scrollOffsetRef.current = scrollTop;
    offsetHourHeightRef.current = height;
    gridScrollTop.set(scrollTop);
    setHourHeight(height);
    setZooms((count) => count + 1);
  };

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
    },
    []
  );
  // The hour at the top stays where it was when the window crosses the
  // workspace's width (the page is drawn afresh there), rather than the grid
  // opening anew at 7 AM or the now line.
  useCarriedAcrossLayouts(
    "calendar-top-hour",
    () =>
      (scrollOffsetRef.current + HOUR_LABEL_CLEARANCE_PX) /
      offsetHourHeightRef.current,
    (topHour: number) => {
      const bottom = 24 * hourHeight - (paneHeight - ABOVE_GRID_PT);
      const top = Math.max(
        0,
        Math.min(topHour * hourHeight - HOUR_LABEL_CLEARANCE_PX, bottom)
      );
      scrollOffsetRef.current = top;
      offsetHourHeightRef.current = hourHeight;
      gridScrollTop.set(top);
      setZooms((count) => count + 1);
    }
  );

  const refresh = useMutation({
    mutationFn: () =>
      Promise.allSettled([
        tasksQuery.refetch(),
        queryClient.invalidateQueries({
          queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDARS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: DAY_DATA_QUERY_KEY }),
        ...visibleCalendarIds.map((calendar) =>
          queryClient.invalidateQueries({
            queryKey: getGoogleEventsByCalendarQueryKey(calendar),
          })
        ),
      ]),
    onSettled: () => {
      scrollRef.current?.scrollTo({
        animated: false,
        y: scrollOffsetRef.current,
      });
    },
  });

  // The empty slot the user tapped, which shows the Event / Task chooser
  // there, and the part of the grid on screen. Any touch outside the chooser's
  // bar removes it (the screen's `onTouchStart`): another slot, a scroll, a
  // page swipe.
  const [chosenSlot, setChosenSlot] = useState<{
    day: Temporal.PlainDate;
    minutes: number;
    scrollTop: number;
    viewportHeight: number;
  } | null>(null);
  // The tap that puts a lifted block down isn't also a tap on a slot.
  const putBlockDownRef = useRef(false);
  const chooseSlot = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      if (putBlockDownRef.current) {
        return;
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined
      );
      setChosenSlot({
        day,
        // The slot under the finger, so the ghost block is drawn around it.
        minutes: Math.floor(minutes / 15) * 15,
        scrollTop: scrollOffsetRef.current,
        viewportHeight: gridViewportHeight.get(),
      });
    },
    [gridViewportHeight]
  );
  // Leaving the tab, or opening a page over it, removes the chooser too,
  // and puts a lifted block down.
  useFocusEffect(
    useCallback(
      () => () => {
        setChosenSlot(null);
        setLifted(null);
      },
      []
    )
  );

  const holdBlock = useCallback(
    (
      day: Temporal.PlainDate,
      id: string,
      event: GoogleEventSource | null = null
    ) => {
      setLifted({ day: day.toString(), event, id });
      setDragging(true);
    },
    [setDragging]
  );
  const letGoOfBlock = useCallback(
    (stillLifted: boolean) => {
      setDragging(false);
      if (!stillLifted) {
        setLifted(null);
      }
    },
    [setDragging]
  );
  // In the workspace, a task dragged from the sidebar lands on this grid.
  const dropGridRef = useDropGrid({
    dayCount: pager.count,
    dayWidth: pager.dayWidth,
    firstDay: pager.date,
    hourHeight,
    leftInset: TIME_GUTTER_WIDTH_PT,
    scrollTopRef: scrollOffsetRef,
  });
  const openTask = useCallback(
    (task: TaskSelectDecoded) => router.push(`/task/${task.id}`),
    [router]
  );
  const openDayNumbers = useCallback(
    (date: string) =>
      router.push({ params: { date }, pathname: "/day-numbers" }),
    [router]
  );
  const clearChosenSlot = useCallback(() => setChosenSlot(null), []);
  const dayFocus = useDayFocus({
    first: pager.date,
    onFocus: clearChosenSlot,
    shown: pager.count,
  });
  // A day picked in the Month view opens in the day view last used.
  const openDay = useCallback(
    (day: Temporal.PlainDate) => {
      setCurrentDate(day);
      setView("days");
    },
    [setCurrentDate, setView]
  );
  const textScale = useCalendarTextScale();
  const today = useAtomValue(todayPlainDateAtom);
  const todayKey = today.toString();
  // The day header row and the all-day row are as tall as the days on
  // screen need, and follow a swipe; see `useStripRowHeight`.
  const allDay = allDayLayout({
    byDay: allDayItemsByDay,
    count: pager.count,
    days: pager.days,
    firstSlot: pager.days.find((day) => day.inView)?.slot ?? 0,
  });
  const headerHeights: Record<number, number> = {};
  const allDayHeights: Record<number, number> = {};
  for (const day of pager.days) {
    headerHeights[day.slot] = dayHeaderRowHeight(
      hasDayStats(metricsByDay.get(day.key)),
      textScale
    );
    allDayHeights[day.slot] = allDayRowHeight(
      allDay.rows[day.slot] ?? 0,
      textScale
    );
  }
  const headerStyle = useStripRowHeight(
    pager,
    headerHeights,
    dayHeaderRowHeight(false, textScale)
  );
  const allDayStyle = useStripRowHeight(
    pager,
    allDayHeights,
    allDayRowHeight(0, textScale)
  );
  // The chooser is drawn outside the strip, so only on a day in view.
  const chosenSlotColumn = chosenSlot
    ? pager.date.until(chosenSlot.day).days
    : -1;
  const goToToday = () => {
    setChosenSlot(null);
    const days = pager.date.until(today).days;
    if (isAgenda && days === 0 && agendaDays.earlier > 0) {
      // Today is somewhere down the list: it goes back to starting there.
      agendaDays.startOver();
    } else if (isAgenda && days === 0) {
      agendaRef.current?.scrollToOffset({ animated: true, offset: 0 });
    } else if (view === "days" && Math.abs(days) === pager.count) {
      // The page beside this one is already drawn: slide to it.
      pager.page(days > 0 ? 1 : -1);
    } else {
      Haptics.selectionAsync().catch(() => undefined);
      setCurrentDate(today);
    }
  };

  // Which way today is while it is out of view, for the Today button.
  const todayWay = isAgenda
    ? agendaTodayWay
    : wayToToday({
        count: pager.count,
        first: pager.date,
        isMonth: view === "month",
        today,
      });

  // A tap on the Calendar tab while the calendar is showing goes to today,
  // as a tab's second tap goes to the top of a list.
  const navigation = useNavigation();
  const onTabPress = useEffectEvent(() => {
    if (navigation.isFocused()) {
      goToToday();
    }
  });
  useEffect(
    () =>
      navigation
        .getParent<TabsNavigation | undefined>()
        ?.addListener("tabPress", onTabPress),
    [navigation]
  );

  const shownDays = () =>
    daysInView({
      agenda: agendaShownDaysRef.current,
      count: pager.count,
      first: pager.date,
      view,
    });
  const isShown = (day: Temporal.PlainDate) => isWithin(day, shownDays());

  // The header's +: a new event at the next half hour, on today when today
  // is on screen and otherwise on the first day shown; in the Month view,
  // on the day that is picked. Where an event can't be made, the chooser
  // says why and offers a task.
  const createFromHeader = () => {
    const create = eventBlockedReason ? openCreateChooserAt : openCreateEventAt;
    setChosenSlot(null);
    create(plusDay(today, shownDays()), nextHalfHourMinutes(timeZone));
  };

  // A new event's day comes into view when it isn't, and the grid's hours
  // scroll to it (under the Month view too, for when its day opens), so
  // the block that appears is in sight.
  const showAddedEvent = (event: EventDraft) => {
    if (!isShown(event.startDate)) {
      setCurrentDate(event.startDate);
    }
    scrollToShow(
      event,
      {
        hourHeight,
        scrollTop: scrollOffsetRef.current,
        viewportHeight: gridViewportHeight.get(),
      },
      (y) => scrollRef.current?.scrollTo({ animated: true, y })
    );
  };

  // A hardware keyboard's shortcuts, in the workspace (see `useShortcuts`).
  const makeRoomFor = useRoomForDays();
  const showDays = (days: number) => {
    setChosenSlot(null);
    setView("days");
    setVisibleDaysCount(days);
    makeRoomFor(days);
  };
  const turn = (pages: 1 | -1) => {
    setChosenSlot(null);
    if (view === "days") {
      pager.page(pages);
    } else if (view === "month") {
      setCurrentDate((day) => day.add({ months: pages }));
    }
  };
  const moveOneDay = (days: 1 | -1) => {
    if (view === "days") {
      setChosenSlot(null);
      setCurrentDate((day) => day.add({ days }));
    }
  };
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const header = useHeaderItems({
    createEvent: createFromHeader,
    goToToday,
    turn,
    view,
  });

  useViewMenuChecks(view, pager.count);
  const showAgenda = () => {
    setView("agenda");
    setCurrentDate(today);
  };
  const showMonth = () => {
    setChosenSlot(null);
    // This month opens on today, with its list.
    if (pager.date.toPlainYearMonth().equals(today.toPlainYearMonth())) {
      setCurrentDate(today);
    }
    setView("month");
  };
  useShortcuts({
    agenda: showAgenda,
    "days-1": () => showDays(1),
    "days-2": () => showDays(2),
    "days-3": () => showDays(3),
    "days-4": () => showDays(4),
    "days-5": () => showDays(5),
    "days-6": () => showDays(6),
    "days-7": () => showDays(7),
    "go-to-date": () => header.popovers.date(),
    month: showMonth,
    "new-event": createFromHeader,
    next: () => turn(1),
    "next-day": () => moveOneDay(1),
    previous: () => turn(-1),
    "previous-day": () => moveOneDay(-1),
    today: goToToday,
  });

  // A pull past the top reads everything again. In the agenda it also
  // lists earlier days.
  const refreshControl = (alsoOnPull?: () => void) => (
    <RefreshControl
      onRefresh={() => {
        alsoOnPull?.();
        if (!refresh.isPending) {
          refresh.mutate();
        }
      }}
      refreshing={refresh.isPending}
      tintColor={isDarkColorScheme ? "#fafafa" : "#0a0a0a"}
    />
  );

  const viewChoices = useViewChoices({
    choices: dayCountChoices,
    count: pager.count,
    hasButton: header.hasViewButton,
    show: { agenda: showAgenda, days: showDays, month: showMonth },
  });
  return (
    <View
      className="bg-background flex-1"
      onTouchStart={() => {
        putBlockDownRef.current = lifted !== null;
        setChosenSlot(null);
        setLifted(null);
      }}
      ref={header.popovers.paneRef}
    >
      <ReportBarHeight />
      {/* The agenda's title is the month at its top. */}
      {isAgenda ? (
        <SidebarToggle leading={header.leading} />
      ) : (
        <CalendarTitle
          barButtons={header.barButtons}
          count={view === "month" ? 1 : pager.count}
          first={pager.date}
          leading={header.leading}
          narrow={header.narrow}
          onPickDate={header.popovers.date}
        />
      )}
      <SettledButtons>
        <Stack.Toolbar placement="right">
          {viewChoices.button}
          {header.beforeMenu}
          <Stack.Toolbar.Menu accessibilityLabel="View options" icon="ellipsis">
            {header.menu}
            {viewChoices.inMenu}
            <Stack.Toolbar.MenuAction
              icon="calendar"
              onPress={() => header.popovers.date()}
            >
              Go to date…
            </Stack.Toolbar.MenuAction>
            {header.calendarsInMenu}
          </Stack.Toolbar.Menu>
          {header.add}
        </Stack.Toolbar>
      </SettledButtons>

      {isAgenda ? (
        <Agenda
          earlier={agendaDays.earlier}
          items={itemsByDay}
          later={agendaDays.later}
          listRef={agendaRef}
          onLoadLater={agendaDays.loadLater}
          onOpenEvent={openEvent}
          onOpenTask={openTask}
          onOpenWorkout={openWorkout}
          onShownDays={showAgendaDays}
          onToggleTask={toggleTaskDone}
          refreshControl={refreshControl(agendaDays.loadEarlier)}
          start={currentDate}
          today={today}
        />
      ) : null}
      {/* Kept built under the Month view, so a day picked there opens in
          the time it takes to draw its columns. */}
      {isAgenda ? null : (
        <GestureDetector gesture={pager.gesture}>
          <View
            accessibilityElementsHidden={view !== "days"}
            className="absolute inset-0"
            importantForAccessibility={
              view === "days" ? "auto" : "no-hide-descendants"
            }
          >
            {/* Day headers */}
            <Animated.View
              className="border-border flex-row border-t border-b"
              style={headerStyle}
            >
              <View
                className="border-border items-end justify-center border-r pr-2"
                style={{ width: TIME_GUTTER_WIDTH_PT }}
              >
                <ZoneLabel day={currentDate} timeZone={timeZone} />
              </View>
              <DayStripRow pager={pager}>
                {({ key }) => (
                  <DayHeader
                    back={dayFocus.back}
                    dayKey={key}
                    dayWidth={pager.dayWidth}
                    isToday={key === todayKey}
                    metrics={metricsByDay.get(key)}
                    onCreate={openCreateChooserForDay}
                    onFocus={dayFocus.onFocus}
                    onOpenNumbers={openDayNumbers}
                    onPage={pager.page}
                  />
                )}
              </DayStripRow>
            </Animated.View>

            {/* The all-day row and the hours, with what a finger carries
                over both. */}
            <View className="flex-1">
              {/* All-day events row; it always shows. Over the grid, for the
                fade under it. */}
              <Animated.View
                className="border-border z-10 flex-row border-b"
                style={allDayStyle}
              >
                <View
                  className="border-border items-end border-r pt-1.5 pr-2"
                  style={{ width: TIME_GUTTER_WIDTH_PT }}
                >
                  <Text
                    adjustsFontSizeToFit
                    className="text-muted-foreground text-[10px]"
                    maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                    numberOfLines={1}
                  >
                    All day
                  </Text>
                </View>
                <DragSessionContext value={dragSession}>
                  <AllDayRow
                    hourHeight={hourHeight}
                    items={allDayItemsByDay}
                    layout={allDay}
                    onBarHeld={holdBlock}
                    onBarLetGo={letGoOfBlock}
                    onDragEvent={dragEvent}
                    onDragTask={dragTask}
                    onOpen={openEvent}
                    onOpenTask={openTask}
                    onToggleTask={toggleTaskDone}
                    pager={pager}
                  />
                </DragSessionContext>
                {/* A block scrolled up under the row fades out below it, so
                  the last of its edge doesn't read as an all-day bar. */}
                <View
                  className="from-background to-background/0 absolute right-0 -bottom-[7px] left-0 h-1.5 bg-linear-to-b"
                  pointerEvents="none"
                />
              </Animated.View>

              {/* Scrollable time grid */}
              <View className="flex-1" ref={dropGridRef}>
                <TimeGrid
                  hourHeight={hourHeight}
                  initialScrollTop={initialScrollTop}
                  key={`${zooms}:${hourHeight}`}
                  onScroll={handleScroll}
                  onZoom={zoomTo}
                  refreshControl={refreshControl()}
                  scrollEnabled={!dragging}
                  scrollRef={scrollRef}
                  scrollTop={gridScrollTop}
                  viewportHeight={gridViewportHeight}
                >
                  {/* Time gutter */}
                  <View
                    className="border-border border-r"
                    style={{ width: TIME_GUTTER_WIDTH_PT }}
                  >
                    {HOURS.map((hour) => (
                      <View
                        className="justify-center pr-1"
                        key={`gutter-${hour}`}
                        style={{ height: hourHeight }}
                      >
                        {hour === 0 ? null : (
                          <Text
                            adjustsFontSizeToFit
                            className="text-muted-foreground text-right text-[10px]"
                            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                            numberOfLines={1}
                            style={{
                              transform: [{ translateY: -hourHeight / 2 }],
                            }}
                          >
                            {formatHourLabel(hour)}
                          </Text>
                        )}
                      </View>
                    ))}
                  </View>

                  {/* A block dragged out of its day stays over the others. */}
                  <DragSessionContext value={dragSession}>
                    <DayStripRow pager={pager} raisedDay={lifted?.day}>
                      {({ key }) => (
                        <DayColumn
                          dayKey={key}
                          dayWidth={pager.dayWidth}
                          events={timedEventsByDay.get(key) ?? NO_ITEMS}
                          hourHeight={hourHeight}
                          isToday={key === todayKey}
                          liftedId={lifted?.day === key ? lifted.id : null}
                          onBlockHeld={holdBlock}
                          onBlockLetGo={letGoOfBlock}
                          onCreateAt={chooseSlot}
                          onDeleteEvent={deleteEvent}
                          onDeleteTask={deleteTask}
                          onDragEvent={dragEvent}
                          onDragTask={dragTask}
                          onDuplicateEvent={duplicateEvent}
                          onDuplicateTask={duplicateTask}
                          onOpenEvent={openEvent}
                          onOpenTask={openTask}
                          onOpenWorkout={openWorkout}
                          onToggleTask={toggleTaskDone}
                          sleeps={sleepSegments.get(key) ?? NO_ITEMS}
                          tasks={taskSegments.get(key) ?? NO_ITEMS}
                          timeZone={timeZone}
                          visibleDays={pager.count}
                          workouts={workoutSegments.get(key) ?? NO_ITEMS}
                        />
                      )}
                    </DayStripRow>
                  </DragSessionContext>
                  {chosenSlot &&
                  chosenSlotColumn >= 0 &&
                  chosenSlotColumn < pager.count ? (
                    <SlotChooser
                      column={chosenSlotColumn}
                      dayWidth={pager.dayWidth}
                      eventBlockedReason={eventBlockedReason}
                      hourHeight={hourHeight}
                      minutes={chosenSlot.minutes}
                      onEvent={() =>
                        openCreateEventAt(chosenSlot.day, chosenSlot.minutes)
                      }
                      onExisting={() =>
                        openScheduleTaskAt(chosenSlot.day, chosenSlot.minutes)
                      }
                      onTask={() =>
                        openCreateTaskAt(chosenSlot.day, chosenSlot.minutes)
                      }
                      scrollTop={chosenSlot.scrollTop}
                      segments={Array.from(
                        { length: pager.count },
                        (_, index) => {
                          const key = pager.date
                            .add({ days: index })
                            .toString();
                          return [
                            ...(timedEventsByDay.get(key) ?? NO_ITEMS),
                            ...(taskSegments.get(key) ?? NO_ITEMS),
                            ...(workoutSegments.get(key) ?? NO_ITEMS),
                          ];
                        }
                      )}
                      slotLabel={formatSlot(
                        chosenSlot.day,
                        chosenSlot.minutes,
                        timeZone
                      )}
                      timeLabel={slotTime(chosenSlot.minutes).toLocaleString(
                        undefined,
                        { hour: "numeric", minute: "2-digit" }
                      )}
                      viewportHeight={chosenSlot.viewportHeight}
                    />
                  ) : null}
                </TimeGrid>
              </View>
              <DragSessionContext value={dragSession}>
                <CarryLayer
                  hourHeight={hourHeight}
                  layerRef={carryLayerRef}
                  style={dragSession.carriedStyle}
                />
              </DragSessionContext>
            </View>
          </View>
        </GestureDetector>
      )}
      {view === "month" ? (
        <MonthView
          items={itemsByDay}
          onCreate={openCreateChooserForDay}
          onOpenDay={openDay}
          onOpenEvent={openEvent}
          onOpenTask={openTask}
          onOpenWorkout={openWorkout}
          onToggleTask={toggleTaskDone}
          today={today}
        />
      ) : null}
      <TodayButton
        day={today.day}
        onPress={goToToday}
        // Not over a block that is held, or the chooser on a slot; and not
        // the header's Today is in the workspace.
        way={lifted || chosenSlot || isWorkspaceMain ? null : todayWay}
      />
      {/* Last, over the Today button too. */}
      {defaultCalendar ? (
        <EventComposer
          calendar={defaultCalendar}
          onAdded={showAddedEvent}
          ref={eventComposer}
        />
      ) : null}
    </View>
  );
}
