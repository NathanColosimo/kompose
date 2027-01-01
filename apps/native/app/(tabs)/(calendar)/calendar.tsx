import type { Task } from "@kompose/api/routers/task/contract";
import { allDayLayout, MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import {
  currentDateAtom,
  mobileHourHeightAtom,
  monthWindows,
  timezoneAtom,
  todayPlainDateAtom,
  todayTickAtom,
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
import { cachedTasks } from "@kompose/state/atoms/tasks";
import { isOfflineAtom } from "@kompose/state/connection";
import type {
  AllDayItem,
  AllDayTask,
  ByDay,
  GoogleEventSource,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import {
  googleEventsByDay,
  sleepSegmentsByDay,
  tasksByDay,
  workoutSegmentsByDay,
} from "@kompose/state/day-items";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  getGoogleEventsByCalendarQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import {
  taskQuestionAtom,
  useCalendarTasks,
  useTaskBlocks,
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { questionBeforeUpdate } from "@kompose/state/subtasks";
import {
  nearestSlotMinutes,
  todayPlainDate,
} from "@kompose/state/temporal-utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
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
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import {
  startTransition,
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
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import {
  ActionSheetIOS,
  Alert,
  Keyboard,
  Platform,
  RefreshControl,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Temporal } from "temporal-polyfill";
import { Agenda, useAgendaDays } from "@/components/calendar/agenda";
import {
  allDayRowHeight,
  allDayRowLabel,
} from "@/components/calendar/all-day-bars";
import { AllDayRow } from "@/components/calendar/all-day-row";
import type { BlockChange } from "@/components/calendar/block-drag";
import { useBlockMenus } from "@/components/calendar/block-menu";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "@/components/calendar/calendar-blocks";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import { CalendarLoadFailed } from "@/components/calendar/calendar-load-failed";
import { useCalendarsMenu } from "@/components/calendar/calendars-menu";
import { CarryLayer } from "@/components/calendar/carry-layer";
import {
  DayColumn,
  DayHeader,
  dayHeaderRowHeight,
  HourGutter,
  HourLines,
  hasDayStats,
  timeTop,
} from "@/components/calendar/day-column";
import { eventDays } from "@/components/calendar/day-paging";
import {
  DayStripRow,
  TIME_GUTTER_WIDTH_PT,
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
  HeaderSearch,
  useOpenEventSearch,
  WhileSearchClosed,
} from "@/components/calendar/header-search";
import { MonthView, useMonthWindows } from "@/components/calendar/month-view";
import { SlotChooser } from "@/components/calendar/slot-chooser";
import type { TrayGrid } from "@/components/calendar/task-tray";
import { TaskTray } from "@/components/calendar/task-tray";
import type { GridPlace } from "@/components/calendar/time-grid";
import { TimeGrid } from "@/components/calendar/time-grid";
import type { TodayWay } from "@/components/calendar/today-button";
import { TodayButton } from "@/components/calendar/today-button";
import { visibleMonthsTitle } from "@/components/calendar/visible-months";
import { TabTitle, useTitleFit } from "@/components/tab-title";
import {
  ceilHalfHourMinutes,
  OTHER_DAY_START_MINUTES,
} from "@/components/tasks/schedule-days";
import { Text } from "@/components/ui/text";
import { UNDO_NOTICE_ROOM } from "@/components/ui/undo-notice";
import { useCalendarsPopover } from "@/components/workspace/bar-popover";
import { useShortcuts } from "@/components/workspace/shortcuts";
import { sidebarTrayAtom } from "@/components/workspace/sidebar-tray";
import {
  SidebarToggle,
  useWorkspacePane,
} from "@/components/workspace/workspace";
import { useBack } from "@/hooks/use-back";
import { useColor } from "@/hooks/use-color";
import {
  draftFromEvent,
  eventEditorDraftAtom,
  useNewEventCalendar,
} from "@/hooks/use-event-editor";
import type { CalendarView } from "@/hooks/use-failed-days";
import { useFailedDays } from "@/hooks/use-failed-days";
import { BAR_ICONS } from "@/lib/bar-icons";
import { phoneViewAtom, workspaceViewAtom } from "@/lib/calendar-view";
import { useColorScheme } from "@/lib/color-scheme-context";
import { impactHaptic, selectionHaptic } from "@/lib/haptics";
import {
  calendarBarHeightAtom,
  usePaneSize,
  useWorkspaceRole,
} from "@/lib/layout";
import { dayFromLink } from "@/lib/link-params";
import { prefetchPage } from "@/lib/page-prefetch";
import { askTaskSaveScope } from "@/lib/scope-alert";
import { BAR_BUTTON_FONT } from "@/lib/stack-options";
import { slotTime } from "@/lib/time-format";

/** A day with nothing on it, the same list each time so its column isn't drawn again. */
const NO_ITEMS: never[] = [];
/** Past the Month view's list opening (260 ms), so drawing the day's page doesn't stop it. */
const PICK_SETTLE_MS = 400;
const HOUR_LABEL_CLEARANCE_PX = 10;
/**
 * From this wide, the workspace's bar names the view shown in a button of
 * its own, which lists the views, as Apple's Calendar has it; narrower,
 * they are in the ⋯ menu, as on the phone.
 */
const VIEW_BUTTON_PANE_WIDTH = 800;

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

function nextHalfHourMinutes(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return ceilHalfHourMinutes(now.hour * 60 + now.minute);
}

/** Scrolls only if the block isn't whole in view above the grid's bottom `covered` points. */
function scrollToShow(
  event: EventDraft,
  grid: {
    covered: number;
    hourHeight: number;
    scrollTop: number;
    viewportHeight: number;
  },
  scrollTo: (y: number) => void
) {
  if (!(event.startTime && event.endTime)) {
    return;
  }
  const top = timeTop(event.startTime, grid.hourHeight);
  const bottom = event.endDate.equals(event.startDate)
    ? timeTop(event.endTime, grid.hourHeight)
    : 24 * grid.hourHeight;
  if (
    top < grid.scrollTop ||
    bottom > grid.scrollTop + grid.viewportHeight - grid.covered
  ) {
    scrollTo(Math.max(0, top - grid.hourHeight));
  }
}

function isWithin(
  day: Temporal.PlainDate,
  { first, last }: { first: Temporal.PlainDate; last: Temporal.PlainDate }
): boolean {
  return (
    Temporal.PlainDate.compare(first, day) <= 0 &&
    Temporal.PlainDate.compare(day, last) <= 0
  );
}

/** Whether `day` is on the page of `count` days from `first`. */
function isOnPage(
  day: Temporal.PlainDate,
  first: Temporal.PlainDate,
  count: number
): boolean {
  return isWithin(day, { first, last: first.add({ days: count - 1 }) });
}

function slotPage(
  pathname: "/schedule-task" | "/task/new",
  day: Temporal.PlainDate,
  minutes: number
) {
  return {
    params: {
      startDate: day.toString(),
      startTime: slotTime(nearestSlotMinutes(minutes)).toString(),
    },
    pathname,
  };
}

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

function useGridDays(
  view: CalendarView,
  day: Temporal.PlainDate
): "around" | "page" | "none" {
  const dayKey = day.toString();
  const [readyDay, setReadyDay] = useState(dayKey);
  if (view !== "month" && readyDay !== dayKey) {
    setReadyDay(dayKey);
  }
  useEffect(() => {
    if (view !== "month" || readyDay === dayKey) {
      return;
    }
    const timer = setTimeout(
      () => startTransition(() => setReadyDay(dayKey)),
      PICK_SETTLE_MS
    );
    return () => clearTimeout(timer);
  }, [dayKey, readyDay, view]);
  if (view === "days") {
    return "around";
  }
  return view === "agenda" || readyDay === dayKey ? "page" : "none";
}

function firstSlotInView(days: { inView: boolean; slot: number }[]) {
  return days.find((day) => day.inView)?.slot ?? 0;
}

function stripRowHeights({
  allDayRows,
  days,
  hasStats,
  textScale,
}: {
  /** The all-day row's lines of bars, by slot. */
  allDayRows: Record<number, number>;
  days: { key: string; slot: number }[];
  hasStats: (key: string) => boolean;
  textScale: number;
}) {
  const headerHeights: Record<number, number> = {};
  const allDayHeights: Record<number, number> = {};
  for (const day of days) {
    headerHeights[day.slot] = dayHeaderRowHeight(hasStats(day.key), textScale);
    allDayHeights[day.slot] = allDayRowHeight(
      allDayRows[day.slot] ?? 0,
      textScale
    );
  }
  return { allDayHeights, headerHeights };
}

type TabsNavigation = NavigationProp<
  ParamListBase,
  string,
  undefined,
  NavigationState,
  object,
  { tabPress: { data: unknown } }
>;

/**
 * The view shown, by name ("Week", "3 days"), and what ‹ and › turn it by
 * ("week", "days"); the agenda, a list from a day on, has no pages.
 */
function viewWords(view: CalendarView, isWeek: boolean, count: number) {
  if (view !== "days") {
    return view === "agenda"
      ? { name: "Agenda", unit: null }
      : { name: "Month", unit: "month" };
  }
  if (isWeek) {
    return { name: "Week", unit: "week" };
  }
  return count === 1
    ? { name: "1 day", unit: "day" }
    : { name: `${count} days`, unit: "days" };
}

/**
 * ← and → turn a page, which the agenda hasn't. The web's ⇧← and ⇧→ go a
 * day where the days aren't whole weeks.
 */
function pageKeys(
  view: CalendarView,
  isWeek: boolean,
  turn: (pages: 1 | -1) => void,
  moveOneDay: (days: 1 | -1) => void
): Record<string, () => void> {
  if (view === "agenda") {
    return {};
  }
  const turns = { next: () => turn(1), previous: () => turn(-1) };
  return view === "days" && !isWeek
    ? {
        ...turns,
        "next-day": () => moveOneDay(1),
        "previous-day": () => moveOneDay(-1),
      }
    : turns;
}

/**
 * The day counts the calendar offers: the web's 1 to 6 in the workspace, 1
 * to 3 where a phone's width has room for no more.
 */
function dayCounts(isWorkspaceMain: boolean) {
  return isWorkspaceMain ? [1, 2, 3, 4, 5, 6] : [1, 2, 3];
}

/**
 * The calendar's buttons after its title: the workspace's View
 * (`VIEW_BUTTON_PANE_WIDTH`) and Calendars, then the phone's in its order.
 */
function CalendarButtons({
  count,
  hasViewButton,
  isWeek,
  onCalendars,
  onNewEvent,
  onSearch,
  show,
  view,
}: {
  count: number;
  hasViewButton: boolean;
  isWeek: boolean;
  onCalendars: () => void;
  onNewEvent: () => void;
  onSearch: () => void;
  show: {
    agenda: () => void;
    days: (count: number) => void;
    month: () => void;
    week: () => void;
  };
  view: CalendarView;
}) {
  const router = useRouter();
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const calendarsMenu = useCalendarsMenu(!isWorkspaceMain);
  const isWaiting = useWorkspacePane()?.buttonsSettled === false;
  // An array: the toolbar reads a menu's own children, not a fragment's.
  const views = [
    ...dayCounts(isWorkspaceMain).map((days) => (
      <Stack.Toolbar.MenuAction
        isOn={view === "days" && count === days}
        key={days}
        onPress={() => show.days(days)}
      >
        {viewWords("days", false, days).name}
      </Stack.Toolbar.MenuAction>
    )),
    <Stack.Toolbar.MenuAction
      isOn={view === "days" && isWeek}
      key="week"
      onPress={show.week}
    >
      Week
    </Stack.Toolbar.MenuAction>,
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
  // A redrawn workspace's buttons wait for the window (`useButtonsSettled`).
  if (isWaiting) {
    return null;
  }
  return (
    <Stack.Toolbar placement="right">
      {hasViewButton ? (
        <Stack.Toolbar.Menu accessibilityLabel="View">
          <Stack.Toolbar.Label>
            {viewWords(view, isWeek, count).name}
          </Stack.Toolbar.Label>
          {views}
        </Stack.Toolbar.Menu>
      ) : null}
      {isWorkspaceMain ? (
        <Stack.Toolbar.Button
          accessibilityLabel="Calendars"
          icon="calendar.badge.checkmark"
          onPress={onCalendars}
        />
      ) : null}
      <Stack.Toolbar.Menu
        accessibilityLabel="View options"
        icon={BAR_ICONS.more}
      >
        {hasViewButton ? null : (
          <Stack.Toolbar.Menu inline>{views}</Stack.Toolbar.Menu>
        )}
        <Stack.Toolbar.MenuAction
          icon="calendar"
          onPress={() => router.push("/go-to-date")}
        >
          Go to date…
        </Stack.Toolbar.MenuAction>
        {calendarsMenu}
      </Stack.Toolbar.Menu>
      <Stack.Toolbar.Button
        accessibilityLabel="New event"
        icon={BAR_ICONS.add}
        onPress={onNewEvent}
      />
      <Stack.Toolbar.Button
        accessibilityLabel="Search events"
        icon={BAR_ICONS.search}
        onPress={onSearch}
      />
    </Stack.Toolbar>
  );
}

/**
 * The workspace's items before the calendar's title, as on the web: Today,
 * and ‹ and › that turn the page by `unit`. Today is in the bar where they
 * fit, as they always do in the agenda, which has no title. On a phone, none.
 */
function useWorkspaceBar({
  isAgenda,
  onToday,
  onTurn,
  title,
  words: { unit },
}: {
  isAgenda: boolean;
  onToday: () => void;
  onTurn: (pages: 1 | -1) => void;
  title: string;
  words: ReturnType<typeof viewWords>;
}) {
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const hasViewButton = usePaneSize().width >= VIEW_BUTTON_PANE_WIDTH;
  // Calendars, ⋯, + and Search; the view's button, with its word, takes
  // about two.
  const buttons = 4 + (hasViewButton ? 2 : 0);
  const today = (
    <Stack.Toolbar.Button key="today" onPress={onToday} style={BAR_BUTTON_FONT}>
      Today
    </Stack.Toolbar.Button>
  );
  const leading =
    unit === null
      ? [today]
      : [
          today,
          <Stack.Toolbar.Button
            accessibilityLabel={`Previous ${unit}`}
            icon="chevron.left"
            key="previous"
            onPress={() => onTurn(-1)}
          />,
          <Stack.Toolbar.Button
            accessibilityLabel={`Next ${unit}`}
            icon="chevron.right"
            key="next"
            onPress={() => onTurn(1)}
          />,
        ];
  const { showsLeading } = useTitleFit({
    buttons,
    leadingCount: leading.length,
    title,
  });
  if (!isWorkspaceMain) {
    return {
      buttons: undefined,
      hasToday: false,
      hasViewButton: false,
      leading: undefined,
    };
  }
  return {
    buttons,
    hasToday: isAgenda || showsLeading,
    hasViewButton,
    leading,
  };
}

export default function CalendarTab() {
  const { colorScheme } = useColorScheme();
  const textColor = useColor("text");
  const mutedColor = useColor("mutedForeground");
  const refreshTint = useColor("refreshTint");
  const queryClient = useQueryClient();
  const { bottom: tabBarHeight } = useSafeAreaInsets();

  const timeZone = useAtomValue(timezoneAtom);
  const [currentDate, setCurrentDate] = useAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(visibleDaysCountAtom);
  const gridWindows = useMemo(() => {
    const { first, last } = eventDays(currentDate);
    return monthWindows(first, last, timeZone);
  }, [currentDate, timeZone]);
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const [{ isWeek, view }, saveView] = useAtom(
    isWorkspaceMain ? workspaceViewAtom : phoneViewAtom
  );
  const isAgenda = view === "agenda";
  const headerHeight = useHeaderHeight();
  const setBarHeight = useSetAtom(calendarBarHeightAtom);
  useEffect(() => {
    if (isWorkspaceMain) {
      setBarHeight(headerHeight);
    }
  }, [headerHeight, isWorkspaceMain, setBarHeight]);
  // A day opened from the week offers the way back to it, until another
  // day count is chosen.
  const [isFromWeek, setFromWeek] = useState(false);
  const agendaDays = useAgendaDays(currentDate, timeZone);
  const monthViewWindows = useMonthWindows(currentDate, timeZone);
  const agendaRef = useAnimatedRef<FlatList>();
  const store = useStore();
  const openSearch = useOpenEventSearch();
  const agendaShownDaysRef = useRef({ first: currentDate, last: currentDate });
  const [agendaTodayWay, setAgendaTodayWay] = useState<TodayWay | null>(null);
  const showAgendaDays = useCallback(
    (first: Temporal.PlainDate, last: Temporal.PlainDate) => {
      agendaShownDaysRef.current = { first, last };
      const now = todayPlainDate(store.get(timezoneAtom));
      if (Temporal.PlainDate.compare(now, first) < 0) {
        setAgendaTodayWay("up");
      } else {
        setAgendaTodayWay(
          Temporal.PlainDate.compare(now, last) > 0 ? "down" : null
        );
      }
    },
    [store]
  );

  // Tasks: use the same query source as mutations to avoid stale editor state.
  // The mutation object is new on every render and `mutate` is not; the day
  // columns are redrawn when a handler they take changes.
  const tasksQuery = useTasksQuery();
  const {
    deleteTask: { mutate: removeTask },
    updateTask: { mutate: mutateTask },
    updateTaskOrAsk,
  } = useTaskMutations();
  const {
    deleteBlock: { mutate: removeBlock },
    updateBlock: { mutate: mutateBlock },
  } = useTaskBlocks();

  const googleCalendars = useAtomValue(googleCalendarsDataAtom);

  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  // Deferred: switched with the view, the new months brought a second render
  // straight after the first.
  const windows = useDeferredValue(
    {
      agenda: agendaDays.windows,
      days: gridWindows,
      month: monthViewWindows,
    }[view]
  );
  const {
    events: googleEvents,
    failedMonths,
    isLoading,
  } = useGoogleEvents({
    visibleCalendars: visibleCalendarIds,
    windows,
  });
  const calendarTasks = useCalendarTasks(windows);

  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const workouts = useAtomValue(workoutsAtom);
  const sleeps = useAtomValue(sleepsAtom);

  const { allDay: allDayEventsByDay, timed: timedEventsByDay } = useMemo(
    () => googleEventsByDay(googleEvents, googleCalendars, timeZone),
    [googleCalendars, googleEvents, timeZone]
  );
  const { allDay: allDayTasksByDay, timed: taskSegments } = useMemo(
    () => tasksByDay(calendarTasks, timeZone),
    [calendarTasks, timeZone]
  );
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
  // The pages beside the one in view: they are four fifths of the blocks.
  const laterItems = useDeferredValue(itemsByDay);

  const router = useRouter();

  // Taken before the first paint and then cleared, so the same link works twice.
  const { date: linkedDate } = useLocalSearchParams<{ date?: string }>();
  useLayoutEffect(() => {
    if (!linkedDate) {
      return;
    }
    const day = dayFromLink(linkedDate);
    if (day) {
      setCurrentDate(day);
    }
    router.setParams({ date: undefined });
  }, [linkedDate, router, setCurrentDate]);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  // The draft the page was built on at press-in, which the push then opens.
  const preparedEvent = useRef<{
    draft: EventDraft;
    source: GoogleEventSource;
  } | null>(null);
  const prepareEvent = useCallback(
    (source: GoogleEventSource) => {
      const draft = draftFromEvent(source, timeZone);
      preparedEvent.current = { draft, source };
      setEventEditorDraft(draft);
      prefetchPage("/event");
    },
    [setEventEditorDraft, timeZone]
  );
  const openEvent = useCallback(
    (source: GoogleEventSource) => {
      const prepared = preparedEvent.current;
      preparedEvent.current = null;
      setEventEditorDraft(
        prepared?.source === source
          ? prepared.draft
          : draftFromEvent(source, timeZone)
      );
      router.push("/event");
    },
    [router, setEventEditorDraft, timeZone]
  );
  const openWorkout = useCallback(
    (workout: PositionedWorkout) => router.push(`/workout/${workout.id}`),
    [router]
  );

  // Declared before the callbacks that clear it: React Compiler leaves out a
  // component that uses a name before its declaration.
  const [chosenSlot, setChosenSlot] = useState<{
    day: Temporal.PlainDate;
    minutes: number;
    scrollTop: number;
    viewportHeight: number;
  } | null>(null);

  const { calendar: defaultCalendar, blockedReason: eventBlockedReason } =
    useNewEventCalendar();
  const eventComposer = useRef<EventComposerHandle>(null);
  const openCreateEventAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      setChosenSlot(null);
      eventComposer.current?.openAtSlot(day, nearestSlotMinutes(minutes));
    },
    []
  );

  const openCreateTaskAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      setChosenSlot(null);
      router.push(slotPage("/task/new", day, minutes));
    },
    [router]
  );

  const openScheduleTaskAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      setChosenSlot(null);
      router.push(slotPage("/schedule-task", day, minutes));
    },
    [router]
  );

  const openCreateChooserAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      if (Platform.OS === "android") {
        const choices = [
          { onPress: () => openCreateEventAt(day, minutes), text: "New event" },
          { onPress: () => openCreateTaskAt(day, minutes), text: "New task" },
          {
            onPress: () => openScheduleTaskAt(day, minutes),
            text: "Pick a task",
          },
        ];
        Alert.alert(
          formatSlot(day, minutes, timeZone),
          eventBlockedReason ?? undefined,
          eventBlockedReason ? choices.slice(1) : choices,
          { cancelable: true }
        );
        return;
      }
      ActionSheetIOS.showActionSheetWithOptions(
        {
          cancelButtonIndex: 3,
          disabledButtonIndices: eventBlockedReason ? [0] : [],
          // `tintColor` is drawn on a disabled action too, unless this is set.
          disabledButtonTintColor: mutedColor,
          message: eventBlockedReason ?? undefined,
          options: ["New event", "New task", "Pick a task", "Cancel"],
          tintColor: textColor,
          title: formatSlot(day, minutes, timeZone),
          userInterfaceStyle: colorScheme,
        },
        (choice) =>
          [openCreateEventAt, openCreateTaskAt, openScheduleTaskAt][choice]?.(
            day,
            minutes
          )
      );
    },
    [
      colorScheme,
      eventBlockedReason,
      mutedColor,
      openCreateEventAt,
      openCreateTaskAt,
      openScheduleTaskAt,
      textColor,
      timeZone,
    ]
  );

  // A split task's block is ticked as worked: its others may be still ahead.
  // Finishing a parent with open subtasks asks first (`TaskQuestionAlerts`).
  const toggleTaskDone = useCallback(
    (task: Task, block?: TaskSegment["block"]) =>
      block
        ? mutateBlock({
            block: { done: !block.done },
            blockId: block.id,
            taskId: task.id,
          })
        : updateTaskOrAsk({
            id: task.id,
            scope: "this",
            task: { status: task.status === "done" ? "todo" : "done" },
          }),
    [mutateBlock, updateTaskOrAsk]
  );

  // `lifted` outlasts `dragging`: a block held and let go where it was stays
  // up with its handles.
  const [lifted, setLifted] = useState<{
    day: string;
    event: GoogleEventSource | null;
    id: string;
  } | null>(null);
  const liftedDay = lifted?.day;
  const [dragging, setDragging] = useAtom(blockDraggingAtom);
  const pager = useDayPager({
    drawn: useGridDays(view, currentDate),
    enabled: !dragging,
    keptDay: liftedDay,
    maxDays: dayCounts(isWorkspaceMain).length,
    // The agenda starts at the day itself.
    week: isWeek && !isAgenda,
  });
  // Not `pager.date` in the Month view: with Week on, the pager kept under it
  // is on the picked day's week, whose Sunday can be in the month before.
  const isMonth = view === "month";
  const firstShown = isMonth ? currentDate : pager.date;
  const shownCount = isMonth ? 1 : pager.count;
  const tasksFailed = hasFailedToLoad(tasksQuery);
  const { eventsFailed, hasDayFailed, hasFailed } = useFailedDays({
    count: pager.count,
    failedMonths,
    first: pager.date,
    picked: currentDate,
    tasksFailed,
    view,
  });
  const dragEvent = useEventDrag(lifted?.event);
  const askTaskQuestion = useSetAtom(taskQuestionAtom);
  const dragTask = useCallback(
    (
      item: AllDayTask | TaskSegment,
      change: BlockChange,
      putBack: () => void
    ) => {
      const { task } = item;
      const fields = taskDropFields(item, change, timeZone);
      // A task with blocks is moved by them, and a block keeps a day and a
      // time: its row from the sidebar, or a block dropped on the all-day
      // row, goes back.
      if (task.blocks.length > 0) {
        if ("block" in item && item.block && fields.startTime !== null) {
          mutateBlock(
            { block: fields, blockId: item.block.id, taskId: task.id },
            { onError: putBack }
          );
        } else {
          putBack();
        }
        return;
      }
      const update = { id: task.id, scope: "this" as const, task: fields };
      // Put back first: the answer may be Cancel. Unscheduling asks nothing
      // and changes only this one, as on the web.
      if (task.seriesMasterId && !change.tray) {
        putBack();
        askTaskSaveScope((scope) => mutateTask({ ...update, scope }));
        return;
      }
      // As for a parent whose move would leave subtasks outside its dates.
      // From the cache: `tasksQuery.data` would give every day a new function
      // whenever a task changes.
      const question = questionBeforeUpdate(
        cachedTasks(queryClient) ?? [],
        update
      );
      if (question) {
        putBack();
        askTaskQuestion(question);
        return;
      }
      mutateTask(update, { onError: putBack });
    },
    [askTaskQuestion, mutateBlock, mutateTask, queryClient, timeZone]
  );

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const carryLayerRef = useAnimatedRef<Animated.View>();
  const gridViewportHeight = useSharedValue(0);
  const [hourHeight, setHourHeight] = useAtom(mobileHourHeightAtom);
  const trayHeight = useSharedValue(0);

  const textScale = useCalendarTextScale();
  const allDay = allDayLayout({
    byDay: allDayItemsByDay,
    count: pager.count,
    days: pager.days,
    firstSlot: firstSlotInView(pager.days),
  });
  const { allDayHeights, headerHeights } = stripRowHeights({
    allDayRows: allDay.rows,
    days: pager.days,
    // The week's days have no room for their numbers.
    hasStats: (key) => pager.count < 7 && hasDayStats(metricsByDay.get(key)),
    textScale,
  });
  const datesHeight = useStripRowHeight(
    pager,
    headerHeights,
    dayHeaderRowHeight(false, textScale)
  );
  const allDayHeight = useStripRowHeight(
    pager,
    allDayHeights,
    allDayRowHeight(0, textScale)
  );
  const datesStyle = useAnimatedStyle(() => ({ height: datesHeight.get() }));
  const allDayStyle = useAnimatedStyle(() => ({ height: allDayHeight.get() }));
  const rowsHeight = useDerivedValue(
    () => datesHeight.get() + allDayHeight.get()
  );
  const { height: paneHeight } = usePaneSize();
  /**
   * Now is near the middle, with no night above it: from 7 AM on, or from an
   * hour before a now that's earlier.
   */
  const nowScrollTop = () => {
    const now = Temporal.Now.plainTimeISO(timeZone)
      .since("00:00")
      .total("hours");
    return Math.max(
      now * hourHeight - 0.4 * paneHeight,
      // Clear of the rows at their tallest: they grow over the hours later.
      Math.min(now - 1, 7) * hourHeight -
        HOUR_LABEL_CLEARANCE_PX -
        dayHeaderRowHeight(true, textScale) -
        allDayRowHeight(MAX_ALL_DAY_LANES + 1, textScale)
    );
  };
  const [openedAt] = useState(nowScrollTop);
  const scrollOffsetRef = useRef(openedAt);
  const gridScrollTop = useSharedValue(openedAt);
  const gridPlace = useSharedValue<GridPlace | null>({
    animated: false,
    y: openedAt,
  });
  const dragSession = useDragSession({
    active: dragging,
    hourHeight,
    layerRef: carryLayerRef,
    pager,
    rowsHeight,
    scrollRef,
    scrollTop: gridScrollTop,
    trayHeight,
    viewportHeight: gridViewportHeight,
  });
  // What a task carried out of the tray, or the workspace's sidebar, needs
  // of the grid. Kept while its fields are, as the sidebar's rows read it.
  const firstDay = useRef(pager.date);
  useLayoutEffect(() => {
    firstDay.current = pager.date;
  });
  const trayGrid = useMemo<TrayGrid>(
    () => ({
      count: pager.count,
      dayWidth: pager.dayWidth,
      firstDay: () => firstDay.current,
      hourHeight,
      onDrop: dragTask,
      onHold: () => {
        setChosenSlot(null);
        setDragging(true);
      },
      onLetGo: () => setDragging(false),
    }),
    [dragTask, hourHeight, pager.count, pager.dayWidth, setDragging]
  );
  const isGridShown = view === "days";
  useEffect(() => {
    if (isWorkspaceMain) {
      // Every row of the sidebar takes it, so the calendar is drawn first.
      startTransition(() =>
        store.set(sidebarTrayAtom, {
          enabled: isGridShown,
          grid: trayGrid,
          session: dragSession,
        })
      );
    }
  }, [dragSession, isGridShown, isWorkspaceMain, store, trayGrid]);
  useEffect(() => () => store.set(sidebarTrayAtom, null), [store]);
  // A pinch's new hour height is laid out in a new grid; see `TimeGrid`.
  const [zooms, setZooms] = useState(0);
  const zoomTo = (height: number, scrollTop: number) => {
    scrollOffsetRef.current = scrollTop;
    setHourHeight(height);
    setZooms((count) => count + 1);
  };

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
    },
    []
  );

  const isOffline = useAtomValue(isOfflineAtom);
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
        // Left scrolled to the spinner's room, it kept a gap above 12 AM.
        y: Math.max(scrollOffsetRef.current, -rowsHeight.get()),
      });
    },
  });

  // The tap that puts a lifted block down isn't also a tap on a slot.
  const putBlockDownRef = useRef(false);
  const chooseSlot = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      if (putBlockDownRef.current) {
        return;
      }
      impactHaptic("Light");
      // The slot's menu can open where the keyboard is.
      Keyboard.dismiss();
      setChosenSlot({
        day,
        // The slot under the finger, so the ghost block is drawn around it.
        minutes: Math.floor(minutes / 15) * 15,
        scrollTop: scrollOffsetRef.current + rowsHeight.get(),
        viewportHeight: gridViewportHeight.get() - rowsHeight.get(),
      });
    },
    [gridViewportHeight, rowsHeight]
  );
  useFocusEffect(
    useCallback(
      () => () => {
        setChosenSlot(null);
        setLifted(null);
      },
      []
    )
  );
  useBack(chosenSlot !== null, () => setChosenSlot(null));
  useBack(lifted !== null, () => setLifted(null));

  const holdBlock = useCallback(
    (
      day: Temporal.PlainDate,
      id: string,
      event: GoogleEventSource | null = null
    ) => {
      setChosenSlot(null);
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
  const openTask = useCallback(
    (task: Task) => router.push(`/task/${task.id}`),
    [router]
  );
  const blockMenus = useBlockMenus({
    onOpenEvent: openEvent,
    onOpenTask: openTask,
    onToggleTask: toggleTaskDone,
    removeBlock,
    removeTask,
    setLifted,
  });
  const openDayNumbers = useCallback(
    (date: string) =>
      router.push({ params: { date }, pathname: "/day-numbers" }),
    [router]
  );
  const openWeekDay = useCallback(
    (day: Temporal.PlainDate) => {
      saveView({ isWeek: false, view: "days" });
      setFromWeek(true);
      setVisibleDaysCount(1);
      setCurrentDate(day);
    },
    [saveView, setCurrentDate, setVisibleDaysCount]
  );
  const backToWeek = useCallback(() => {
    setChosenSlot(null);
    setFromWeek(false);
    saveView({ isWeek: true, view: "days" });
  }, [saveView]);
  const openDay = useCallback(
    (day: Temporal.PlainDate) => {
      setCurrentDate(day);
      saveView({ isWeek, view: "days" });
    },
    [isWeek, saveView, setCurrentDate]
  );
  const today = useAtomValue(todayPlainDateAtom);
  const todayKey = today.toString();
  const goToToday = () => {
    setChosenSlot(null);
    gridPlace.set({ animated: true, y: nowScrollTop() });
    const days = pager.date.until(pager.todayPage).days;
    if (isAgenda && days === 0 && agendaDays.earlier > 0) {
      // Today is somewhere down the list: it goes back to starting there.
      agendaDays.startOver();
    } else if (isAgenda && days === 0) {
      agendaRef.current?.scrollToOffset({ animated: true, offset: 0 });
    } else if (view === "days" && Math.abs(days) === pager.count) {
      // The page beside this one is already drawn: slide to it.
      pager.page(days > 0 ? 1 : -1);
    } else {
      selectionHaptic();
      setCurrentDate(today);
    }
  };

  const todayWay = isAgenda
    ? agendaTodayWay
    : wayToToday({ count: shownCount, first: firstShown, isMonth, today });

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

  const onTick = useEffectEvent(() => {
    const day = store.get(todayPlainDateAtom);
    if (!day.equals(today) && currentDate.equals(today)) {
      // A calendar left on today goes on to the next one.
      setCurrentDate(day);
    } else if (navigation.isFocused() || !gridPlace.get()) {
      // Its tab is built with the app, and can be opened hours later.
      return;
    }
    gridPlace.set({ animated: false, y: nowScrollTop() });
  });
  useEffect(() => store.sub(todayTickAtom, onTick), [store]);

  const shownDays = () => {
    if (isAgenda) {
      return agendaShownDaysRef.current;
    }
    return {
      first: firstShown,
      last: firstShown.add({ days: shownCount - 1 }),
    };
  };

  const createFromHeader = () => {
    const shown = shownDays();
    const day = isWithin(today, shown) ? today : shown.first;
    const minutes = nextHalfHourMinutes(timeZone);
    setChosenSlot(null);
    if (eventBlockedReason) {
      openCreateChooserAt(day, minutes);
    } else {
      eventComposer.current?.open(day, minutes);
    }
  };

  const showAddedEvent = (event: EventDraft) => {
    if (!isWithin(event.startDate, shownDays())) {
      setCurrentDate(event.startDate);
    }
    scrollToShow(
      event,
      {
        covered: tabBarHeight + UNDO_NOTICE_ROOM,
        hourHeight,
        scrollTop: scrollOffsetRef.current + rowsHeight.get(),
        viewportHeight: gridViewportHeight.get() - rowsHeight.get(),
      },
      (y) =>
        scrollRef.current?.scrollTo({
          animated: true,
          y: y - rowsHeight.get(),
        })
    );
  };

  const shows = {
    agenda: () => {
      saveView({ isWeek, view: "agenda" });
      setCurrentDate(today);
    },
    days: (days: number) => {
      setChosenSlot(null);
      saveView({ isWeek: false, view: "days" });
      setFromWeek(false);
      setVisibleDaysCount(days);
    },
    month: () => {
      setChosenSlot(null);
      // This month opens on today.
      if (pager.date.toPlainYearMonth().equals(today.toPlainYearMonth())) {
        setCurrentDate(today);
      }
      saveView({ isWeek, view: "month" });
    },
    week: () => {
      setChosenSlot(null);
      saveView({ isWeek: true, view: "days" });
      setFromWeek(false);
    },
  };
  const title = visibleMonthsTitle(firstShown, shownCount);
  const turn = (pages: 1 | -1) => {
    setChosenSlot(null);
    if (isMonth) {
      setCurrentDate((day) => day.add({ months: pages }));
    } else {
      pager.page(pages);
    }
  };
  const moveOneDay = (days: 1 | -1) => {
    setChosenSlot(null);
    setCurrentDate((day) => day.add({ days }));
  };
  const words = viewWords(view, isWeek, pager.count);
  const bar = useWorkspaceBar({
    isAgenda,
    onToday: goToToday,
    onTurn: turn,
    title,
    words,
  });
  useShortcuts({
    ...Object.fromEntries(
      dayCounts(isWorkspaceMain).map((days) => [
        `days-${days}`,
        () => shows.days(days),
      ])
    ),
    week: shows.week,
    "new-event": createFromHeader,
    today: goToToday,
    ...pageKeys(view, isWeek, turn, moveOneDay),
  });
  const { open: openCalendars, paneRef } = useCalendarsPopover();

  const refreshControl = (alsoOnPull?: () => void) => (
    <RefreshControl
      onRefresh={() => {
        alsoOnPull?.();
        if (!refresh.isPending) {
          refresh.mutate();
        }
      }}
      refreshing={refresh.isPending && !isOffline}
      tintColor={refreshTint}
    />
  );

  return (
    <View
      className="bg-background flex-1"
      onTouchStart={() => {
        putBlockDownRef.current = lifted !== null;
        setChosenSlot(null);
        setLifted(null);
      }}
      ref={paneRef}
    >
      <WhileSearchClosed>
        {/* The agenda's title is the month at its top. */}
        {isAgenda ? (
          <SidebarToggle leading={bar.leading} />
        ) : (
          <TabTitle buttons={bar.buttons} leading={bar.leading}>
            {title}
          </TabTitle>
        )}
        <CalendarButtons
          count={pager.count}
          hasViewButton={bar.hasViewButton}
          isWeek={isWeek}
          onCalendars={openCalendars}
          onNewEvent={createFromHeader}
          onSearch={openSearch}
          show={shows}
          view={view}
        />
      </WhileSearchClosed>

      {isAgenda ? (
        <Agenda
          earlier={agendaDays.earlier}
          hasFailed={hasFailed}
          isLoading={isLoading}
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
      {/* Stays built under the Agenda and the Month view. After the Agenda,
          whose list must be the screen's first view for the tab bar to follow
          it. */}
      <GestureDetector gesture={pager.gesture}>
        <View
          accessibilityElementsHidden={view !== "days"}
          className={
            isAgenda ? "absolute inset-0 opacity-0" : "absolute inset-0"
          }
          pointerEvents={isAgenda ? "none" : "auto"}
        >
          <Animated.View
            className="border-border bg-background z-10 flex-row border-t border-b"
            style={datesStyle}
          >
            <View
              className="border-border border-r"
              style={{ width: TIME_GUTTER_WIDTH_PT }}
            />
            <DayStripRow pager={pager}>
              {({ key }) => (
                <DayHeader
                  dayKey={key}
                  dayWidth={pager.dayWidth}
                  inWeek={pager.count === 7}
                  isToday={key === todayKey}
                  metrics={metricsByDay.get(key)}
                  onBackToWeek={
                    isFromWeek && pager.count === 1 ? backToWeek : undefined
                  }
                  onOpenDay={openWeekDay}
                  onOpenNumbers={openDayNumbers}
                />
              )}
            </DayStripRow>
          </Animated.View>

          <View className="z-10 flex-1" pointerEvents="box-none">
            <Animated.View
              className="border-border bg-background flex-row border-b"
              style={allDayStyle}
            >
              <View
                className="border-border items-end justify-center border-r pr-2"
                style={{ width: TIME_GUTTER_WIDTH_PT }}
              >
                <Text
                  adjustsFontSizeToFit
                  className="text-muted-foreground text-right text-[10px]"
                  maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                  numberOfLines={2}
                >
                  {allDayRowLabel(pager.days, itemsByDay)}
                </Text>
              </View>
              <DragSessionContext value={dragSession}>
                <AllDayRow
                  hourHeight={hourHeight}
                  items={allDayItemsByDay}
                  layout={allDay}
                  menuOf={blockMenus}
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
              {/* A block's last edge, scrolled up under the row, read as an
                all-day bar. */}
              <View
                className="from-background to-background/0 absolute right-0 -bottom-[7px] left-0 h-1.5 bg-linear-to-b"
                pointerEvents="none"
              />
            </Animated.View>
            <DragSessionContext value={dragSession}>
              <CarryLayer hourHeight={hourHeight} layerRef={carryLayerRef} />
            </DragSessionContext>
          </View>

          <TimeGrid
            hourHeight={hourHeight}
            initialScrollTop={() => scrollOffsetRef.current}
            key={zooms}
            onScroll={handleScroll}
            onZoom={zoomTo}
            place={gridPlace}
            refreshControl={refreshControl()}
            rowsHeight={rowsHeight}
            scrollEnabled={!dragging}
            scrollRef={scrollRef}
            scrollTop={gridScrollTop}
            viewportHeight={gridViewportHeight}
          >
            <HourLines hourHeight={hourHeight} left={TIME_GUTTER_WIDTH_PT} />
            <HourGutter
              daysWidth={pager.count * pager.dayWidth}
              hourHeight={hourHeight}
              showsNow={isOnPage(today, pager.date, pager.count)}
              width={TIME_GUTTER_WIDTH_PT}
            />

            <DragSessionContext value={dragSession}>
              <DayStripRow pager={pager} raisedDay={liftedDay}>
                {({ inView, key }) => (
                  <DayColumn
                    dayKey={key}
                    dayWidth={pager.dayWidth}
                    events={
                      (inView ? itemsByDay : laterItems).timed.get(key) ??
                      NO_ITEMS
                    }
                    hourHeight={hourHeight}
                    isToday={key === todayKey}
                    liftedId={lifted?.day === key ? lifted.id : null}
                    menuOf={blockMenus}
                    onBlockHeld={holdBlock}
                    onBlockLetGo={letGoOfBlock}
                    onCreateAt={chooseSlot}
                    onDragEvent={dragEvent}
                    onDragTask={dragTask}
                    onOpenEvent={openEvent}
                    onOpenTask={openTask}
                    onOpenWorkout={openWorkout}
                    onPrepareEvent={prepareEvent}
                    onToggleTask={toggleTaskDone}
                    sleeps={sleepSegments.get(key) ?? NO_ITEMS}
                    tasks={
                      (inView ? itemsByDay : laterItems).tasks.get(key) ??
                      NO_ITEMS
                    }
                    visibleDays={pager.count}
                    workouts={
                      (inView ? itemsByDay : laterItems).workouts.get(key) ??
                      NO_ITEMS
                    }
                  />
                )}
              </DayStripRow>
            </DragSessionContext>
            {/* Drawn outside the strip, so only on a day in view. */}
            {chosenSlot && isOnPage(chosenSlot.day, pager.date, pager.count) ? (
              <SlotChooser
                column={pager.date.until(chosenSlot.day).days}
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
                onExistingPressIn={() =>
                  prefetchPage(
                    slotPage(
                      "/schedule-task",
                      chosenSlot.day,
                      chosenSlot.minutes
                    )
                  )
                }
                onTask={() =>
                  openCreateTaskAt(chosenSlot.day, chosenSlot.minutes)
                }
                onTaskPressIn={() =>
                  prefetchPage(
                    slotPage("/task/new", chosenSlot.day, chosenSlot.minutes)
                  )
                }
                scrollTop={chosenSlot.scrollTop}
                segments={Array.from({ length: pager.count }, (_, index) => {
                  const key = pager.date.add({ days: index }).toString();
                  return [
                    ...(timedEventsByDay.get(key) ?? NO_ITEMS),
                    ...(taskSegments.get(key) ?? NO_ITEMS),
                    ...(workoutSegments.get(key) ?? NO_ITEMS),
                  ];
                })}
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
      </GestureDetector>
      {isMonth ? (
        <MonthView
          hasDayFailed={hasDayFailed}
          hasFailed={hasFailed}
          items={itemsByDay}
          // Today at the next half hour, other days at 9 AM.
          onCreate={(day) =>
            openCreateChooserAt(
              day,
              day.equals(todayPlainDate(timeZone))
                ? nextHalfHourMinutes(timeZone)
                : OTHER_DAY_START_MINUTES
            )
          }
          onOpenDay={openDay}
          onOpenEvent={openEvent}
          onOpenTask={openTask}
          onOpenWorkout={openWorkout}
          onToggleTask={toggleTaskDone}
          tasks={tasksQuery.data}
          today={today}
        />
      ) : null}
      <TodayButton
        day={today.day}
        onPress={goToToday}
        way={lifted || chosenSlot || bar.hasToday ? null : todayWay}
      />
      <CalendarLoadFailed
        events={eventsFailed}
        tasks={tasksFailed}
        trayHeight={trayHeight}
      />
      <DragSessionContext value={dragSession}>
        <TaskTray
          dragging={dragging}
          grid={trayGrid}
          hasFailed={tasksFailed}
          height={trayHeight}
          // Not in the workspace, whose sidebar is its tray.
          isShown={isGridShown && !isWorkspaceMain}
          onOpen={openTask}
          tasks={tasksQuery.data}
          today={today}
        />
      </DragSessionContext>
      <HeaderSearch
        allDayEvents={allDayEventsByDay}
        onOpen={openEvent}
        timedEvents={timedEventsByDay}
        today={today}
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
