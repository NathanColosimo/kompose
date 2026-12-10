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
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { isCalendarVisible } from "@kompose/state/atoms/visible-calendars";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  getGoogleEventsByCalendarQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasks } from "@kompose/state/hooks/use-tasks";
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
import type {
  CalendarOption,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import { useCalendarsMenu } from "@/components/calendar/calendars-menu";
import { CarryLayer } from "@/components/calendar/carry-layer";
import {
  DayColumn,
  DayHeader,
  dayHeaderRowHeight,
  HOURS,
  HourLines,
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
import { useEventDrag } from "@/components/calendar/event-drag";
import {
  HeaderSearch,
  useOpenEventSearch,
  WhileSearchClosed,
} from "@/components/calendar/header-search";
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
  newEventDraft,
} from "@/hooks/use-event-editor";
import { useColorScheme } from "@/lib/color-scheme-context";
import { impactHaptic, selectionHaptic } from "@/lib/haptics";
import { dayFromLink } from "@/lib/link-params";
import { askTaskSaveScope } from "@/lib/scope-alert";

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

/** In minutes from midnight; 11:30 PM at the latest, the day's last slot. */
function nextHalfHourMinutes(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return Math.min(
    Math.ceil((now.hour * 60 + now.minute) / 30) * 30,
    23 * 60 + 30
  );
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

type TabsNavigation = NavigationProp<
  ParamListBase,
  string,
  undefined,
  NavigationState,
  object,
  { tabPress: { data: unknown } }
>;

export default function CalendarTab() {
  const { colorScheme } = useColorScheme();
  const textColor = useColor("text");
  const refreshTint = useColor("refreshTint");
  const queryClient = useQueryClient();

  const timeZone = useAtomValue(timezoneAtom);
  const [currentDate, setCurrentDate] = useAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(mobileVisibleDaysCountAtom);
  const gridWindows = useAtomValue(eventWindowsAtom);
  const [view, setView] = useState<"days" | "agenda" | "month">("days");
  const isAgenda = view === "agenda";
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
  const googleAccounts = useAtomValue(googleAccountsDataAtom);
  const isLoadingCalendars = useAtomValue(googleCalendarsLoadingAtom);

  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  // Deferred: switched with the view, the new months brought a second render
  // straight after the first.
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

  const { allDay: allDayEventsByDay, timed: timedEventsByDay } = useMemo(
    () => googleEventsByDay(googleEvents, googleCalendars, timeZone),
    [googleCalendars, googleEvents, timeZone]
  );
  const { allDay: allDayTasksByDay, timed: taskSegments } = useMemo(
    () => tasksByDay(tasksQuery.data ?? [], timeZone),
    [tasksQuery.data, timeZone]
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

  const allCalendarOptions = useMemo<CalendarOption[]>(
    () =>
      googleCalendars.map((calendar) => ({
        accessRole: calendar.calendar.accessRole ?? null,
        accountId: calendar.accountId,
        calendarId: calendar.calendar.id,
        color: calendar.calendar.backgroundColor ?? null,
        label: calendar.calendar.summary ?? "Calendar",
      })),
    [googleCalendars]
  );
  const visibleCalendarOptions = useMemo(
    () =>
      allCalendarOptions.filter((option) =>
        isCalendarVisible(
          visibleCalendarIds,
          option.accountId,
          option.calendarId
        )
      ),
    [allCalendarOptions, visibleCalendarIds]
  );

  // New events go to a shown calendar the user can write to, so they don't
  // land somewhere hidden (as on web).
  const defaultCalendar = visibleCalendarOptions.find((option) =>
    canWriteCalendar(option.accessRole)
  );
  const openCreateEventAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      if (defaultCalendar) {
        openEventEditor(
          newEventDraft(defaultCalendar, day, nearestSlotMinutes(minutes))
        );
      }
    },
    [defaultCalendar, openEventEditor]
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

  // Why a new event is off, when it is.
  const eventBlockedReason = defaultCalendar
    ? null
    : eventCreationBlockedReason({
        hasGoogleAccount: googleAccounts.length > 0,
        loading: isLoadingCalendars,
      });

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

  const toggleTaskDone = useCallback(
    (task: TaskSelectDecoded) =>
      mutateTask({
        id: task.id,
        scope: "this",
        task: { status: task.status === "done" ? "todo" : "done" },
      }),
    [mutateTask]
  );

  // `lifted` outlasts `dragging`: a block held and let go where it was stays
  // up with its handles.
  const [lifted, setLifted] = useState<{
    day: string;
    event: GoogleEventSource | null;
    id: string;
  } | null>(null);
  const [dragging, setDragging] = useAtom(blockDraggingAtom);
  const pager = useDayPager({
    drawn: view === "days",
    enabled: !dragging,
    keptDay: lifted?.day,
  });
  // Not `pager.date` in the Month view: with Week on, the pager kept under it
  // is on the picked day's week, whose Sunday can be in the month before.
  const isMonth = view === "month";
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
      if (task.seriesMasterId) {
        putBack();
        askTaskSaveScope((scope) => mutateTask({ ...update, scope }));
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

  const firstScrollTop =
    DEFAULT_SCROLL_HOUR * hourHeight - HOUR_LABEL_CLEARANCE_PX;
  const scrollOffsetRef = useRef(firstScrollTop);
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
      impactHaptic("Light");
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
      selectionHaptic();
      setCurrentDate(today);
    }
  };

  const todayWay = isAgenda
    ? agendaTodayWay
    : wayToToday({
        count: pager.count,
        first: pager.date,
        isMonth: view === "month",
        today,
      });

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

  const createFromHeader = () => {
    const shownDays = view === "month" ? 1 : pager.count;
    const shown = isAgenda
      ? agendaShownDaysRef.current
      : { first: pager.date, last: pager.date.add({ days: shownDays - 1 }) };
    const isTodayShown =
      Temporal.PlainDate.compare(shown.first, today) <= 0 &&
      Temporal.PlainDate.compare(today, shown.last) <= 0;
    const create = eventBlockedReason ? openCreateChooserAt : openCreateEventAt;
    setChosenSlot(null);
    create(isTodayShown ? today : shown.first, nextHalfHourMinutes(timeZone));
  };

  const refreshControl = (alsoOnPull?: () => void) => (
    <RefreshControl
      onRefresh={() => {
        alsoOnPull?.();
        if (!refresh.isPending) {
          refresh.mutate();
        }
      }}
      refreshing={refresh.isPending}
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
    >
      <WhileSearchClosed>
        {/* The agenda's title is the month at its top. */}
        {isAgenda ? null : (
          <TabTitle>
            {visibleMonthsTitle(pager.date, view === "month" ? 1 : pager.count)}
          </TabTitle>
        )}
        <Stack.Toolbar placement="right">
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
                isOn={isMonth}
                onPress={() => {
                  setChosenSlot(null);
                  // This month opens on today, with its list.
                  if (
                    pager.date
                      .toPlainYearMonth()
                      .equals(today.toPlainYearMonth())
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
          <Stack.Toolbar.Button
            accessibilityLabel="Search events"
            icon="magnifyingglass"
            onPress={openSearch}
          />
        </Stack.Toolbar>
      </WhileSearchClosed>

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
                    onOpenNumbers={openDayNumbers}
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
                <HourLines
                  hourHeight={hourHeight}
                  left={TIME_GUTTER_WIDTH_PT}
                />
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
                          className="text-muted-foreground dark:text-foreground/70 text-right text-[11px]"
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
      {isMonth ? (
        <MonthView
          items={itemsByDay}
          // Today at the next half hour, other days at 9 AM.
          onCreate={(day) =>
            openCreateChooserAt(
              day,
              day.equals(todayPlainDate(timeZone))
                ? nextHalfHourMinutes(timeZone)
                : 9 * 60
            )
          }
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
      <HeaderSearch
        allDayEvents={allDayEventsByDay}
        onOpen={openEvent}
        timedEvents={timedEventsByDay}
        today={today}
      />
    </View>
  );
}
