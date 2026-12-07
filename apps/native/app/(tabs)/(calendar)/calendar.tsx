import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  currentDateAtom,
  eventWindowsAtom,
  mobileHourHeightAtom,
  mobileVisibleDaysCountAtom,
  timezoneAtom,
  todayPlainDateAtom,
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
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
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
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import { ActionSheetIOS, RefreshControl, View } from "react-native";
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
import { MonthView, useMonthWindows } from "@/components/calendar/month-view";
import { SlotChooser } from "@/components/calendar/slot-chooser";
import { TimeGrid } from "@/components/calendar/time-grid";
import type { TodayWay } from "@/components/calendar/today-button";
import { TodayButton } from "@/components/calendar/today-button";
import { visibleMonthsTitle } from "@/components/calendar/visible-months";
import { TabTitle } from "@/components/tab-title";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import {
  draftFromEvent,
  eventEditorDraftAtom,
  useNewEventCalendar,
} from "@/hooks/use-event-editor";
import { useColorScheme } from "@/lib/color-scheme-context";
import { askScope } from "@/lib/scope-alert";

/** A day with nothing on it, the same list each time so its column isn't drawn again. */
const NO_ITEMS: never[] = [];
const DEFAULT_SCROLL_HOUR = 7;
const HOUR_LABEL_CLEARANCE_PX = 10;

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

export default function CalendarTab() {
  const { colorScheme, isDarkColorScheme } = useColorScheme();
  const textColor = useColor("text");
  const queryClient = useQueryClient();

  const timeZone = useAtomValue(timezoneAtom);
  const [currentDate, setCurrentDate] = useAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(mobileVisibleDaysCountAtom);
  const gridWindows = useAtomValue(eventWindowsAtom);
  // The agenda takes the grid's place, and lists the days from the current
  // date on. Kept until the app is closed.
  const [view, setView] = useState<"days" | "agenda" | "month">("days");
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
    tasksQuery,
    updateTask: { mutate: mutateTask },
  } = useTasks();

  const calendarsMenu = useCalendarsMenu();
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
  const { allDay: allDayTasksByDay, timed: taskSegments } = useMemo(
    () => tasksByDay(tasksQuery.data ?? [], timeZone),
    [tasksQuery.data, timeZone]
  );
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

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const carryLayerRef = useAnimatedRef<Animated.View>();
  const gridViewportHeight = useSharedValue(0);
  const [hourHeight, setHourHeight] = useAtom(mobileHourHeightAtom);

  // Track scroll position so we can restore it after a pull-to-refresh, and
  // start a zoomed grid at its place. It starts at 7 AM, a little above the
  // hour so its whole gutter label shows.
  const firstScrollTop =
    DEFAULT_SCROLL_HOUR * hourHeight - HOUR_LABEL_CLEARANCE_PX;
  const scrollOffsetRef = useRef(firstScrollTop);
  // The same on the UI thread, for what follows the scroll there.
  const gridScrollTop = useSharedValue(firstScrollTop);
  const dragSession = useDragSession({
    active: dragging,
    hourHeight,
    layerRef: carryLayerRef,
    pager,
    scrollRef,
    scrollTop: gridScrollTop,
    viewportHeight: gridViewportHeight,
  });
  // A pinch's new hour height is laid out in a new grid; see `TimeGrid`.
  const [zooms, setZooms] = useState(0);
  const zoomTo = (height: number, scrollTop: number) => {
    scrollOffsetRef.current = scrollTop;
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
  const openTask = useCallback(
    (task: TaskSelectDecoded) => router.push(`/task/${task.id}`),
    [router]
  );
  const openDayNumbers = useCallback(
    (date: string) =>
      router.push({ params: { date }, pathname: "/day-numbers" }),
    [router]
  );
  // A day picked in the Month view opens in the day view last used.
  const openDay = useCallback(
    (day: Temporal.PlainDate) => {
      setCurrentDate(day);
      setView("days");
    },
    [setCurrentDate]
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

  return (
    <View
      className="bg-background flex-1"
      onTouchStart={() => {
        putBlockDownRef.current = lifted !== null;
        setChosenSlot(null);
        setLifted(null);
      }}
    >
      {/* The agenda's title is the month at its top. */}
      {isAgenda ? null : (
        <TabTitle>
          {visibleMonthsTitle(pager.date, view === "month" ? 1 : pager.count)}
        </TabTitle>
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Search"
          icon="magnifyingglass"
          onPress={() => router.push("/search")}
        />
        <Stack.Toolbar.Menu accessibilityLabel="View options" icon="ellipsis">
          <Stack.Toolbar.Menu inline>
            {[1, 2, 3].map((days) => (
              <Stack.Toolbar.MenuAction
                isOn={view === "days" && pager.count === days}
                key={days}
                onPress={() => {
                  setChosenSlot(null);
                  setView("days");
                  setVisibleDaysCount(days);
                }}
              >
                {days === 1 ? "1 day" : `${days} days`}
              </Stack.Toolbar.MenuAction>
            ))}
            <Stack.Toolbar.MenuAction
              isOn={isAgenda}
              onPress={() => {
                setView("agenda");
                setCurrentDate(today);
              }}
            >
              Agenda
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              isOn={view === "month"}
              onPress={() => {
                setChosenSlot(null);
                // This month opens on today, with its list.
                if (
                  pager.date.toPlainYearMonth().equals(today.toPlainYearMonth())
                ) {
                  setCurrentDate(today);
                }
                setView("month");
              }}
            >
              Month
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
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
          icon="plus"
          onPress={createFromHeader}
        />
      </Stack.Toolbar>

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
                className="border-border border-r"
                style={{ width: TIME_GUTTER_WIDTH_PT }}
              />
              <DayStripRow pager={pager}>
                {({ key }) => (
                  <DayHeader
                    dayKey={key}
                    dayWidth={pager.dayWidth}
                    isToday={key === todayKey}
                    metrics={metricsByDay.get(key)}
                    onCreate={openCreateChooserForDay}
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
              <TimeGrid
                hourHeight={hourHeight}
                initialScrollTop={() => scrollOffsetRef.current}
                key={zooms}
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
                        onDragEvent={dragEvent}
                        onDragTask={dragTask}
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
                        const key = pager.date.add({ days: index }).toString();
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
              <CarryLayer
                hourHeight={hourHeight}
                layerRef={carryLayerRef}
                style={dragSession.carriedStyle}
              />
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
        // Not over a block that is held, or the chooser on a slot.
        way={lifted || chosenSlot ? null : todayWay}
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
