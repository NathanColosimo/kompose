import {
  dayFocusAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import type { NavigatorContentProps } from "expo-router";
import { createStandardRouterNavigator, TabRouter } from "expo-router";
// Expo Router's own tabs add the tabs not yet opened to the state this way,
// so each column has its route before it is first navigated to.
import {
  appendMissingPlaceholderTabDescriptors,
  appendMissingPlaceholderTabRoutes,
} from "expo-router/build/standard-navigation/appendMissingPlaceholderTabRoutes";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { PanelLeft, Settings } from "lucide-react-native";
import type { ReactElement, ReactNode } from "react";
import {
  createContext,
  use,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dimensions,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import type { CSSAnimationKeyframes } from "react-native-reanimated";
import Animated, {
  cubicBezier,
  FadeIn,
  FadeOut,
  useAnimatedReaction,
  useAnimatedStyle,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import {
  dayCapacity,
  dayStripWidth,
  MIN_DAY_SHOWN_PT,
  TIME_GUTTER_WIDTH_PT,
} from "@/components/calendar/day-strip";
import { Avatar } from "@/components/settings/settings-list";
import { onTasksTabAtom, pickedListAtom } from "@/components/tasks/picked-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";
import { useColorScheme } from "@/lib/color-scheme-context";
import type { WorkspaceRole } from "@/lib/layout";
import {
  HOVER,
  InspectorMotionContext,
  inspectorOverWidthAtom,
  inspectorPlaceAtom,
  PaneSizeProvider,
  useInspectorWidth,
  WORKSPACE_MIN_WIDTH,
  WorkspaceRoleContext,
} from "@/lib/layout";
import { THEME } from "@/lib/theme";
import { ListRail, RAIL_WIDTH } from "./list-rail";
import { useShortcutStates, useShortcuts } from "./shortcuts";
import { TaskDragProvider, useSidebarDrop } from "./task-drag";

/** The sidebar's list, beside the rail of lists at its left. */
const LIST_WIDTH = 340;
/**
 * In a window narrower than this (an iPad mini upright, a narrowed window)
 * the list is narrower, so the days beside it keep the header's ‹ and ›.
 */
const NARROW_WINDOW_WIDTH = 900;
const NARROW_LIST_WIDTH = 308;

/**
 * The least the list narrows to, so a week fits beside it in a 13-inch
 * iPad upright (1032 pt), as on the web at that width, where its list is
 * about 240 px.
 */
const MIN_LIST_WIDTH = 240;

/**
 * The sidebar's width, the rail and the list; the inspector is as wide.
 * The list gives up width, down to `MIN_LIST_WIDTH`, where the calendar
 * beside it would otherwise show fewer than seven days; a narrow window
 * keeps its own.
 */
export function sidebarWidth(windowWidth: number) {
  if (windowWidth < NARROW_WINDOW_WIDTH) {
    return RAIL_WIDTH + NARROW_LIST_WIDTH;
  }
  const leftForList = windowWidth - RAIL_WIDTH - dayStripWidth(7);
  return (
    RAIL_WIDTH + Math.min(LIST_WIDTH, Math.max(MIN_LIST_WIDTH, leftForList))
  );
}
/**
 * The fewest days the sidebar is shown beside. Where fewer would be left (an
 * iPad mini upright), it is drawn over the calendar, as iPadOS draws a
 * sidebar over the content in a narrow window: beside three days, it took
 * half the window, and the bar's Today, Search and + went into its menu.
 */
const MIN_DAYS_BESIDE_SIDEBAR = 4;
/** The settings card, centred over the workspace. */
const CARD_MAX_WIDTH = 620;
const CARD_MAX_HEIGHT = 660;

interface WorkspacePane {
  /** False until the window has settled; see `useButtonsSettled`. */
  buttonsSettled: boolean;
  /** Leaves the settings card for the calendar. */
  closeCard: () => void;
  role: WorkspaceRole;
  /** The sidebar is drawn over the calendar (a narrow window). */
  sidebarOver: boolean;
  sidebarShown: boolean;
  toggleSidebar: () => void;
}

const WorkspacePaneContext = createContext<WorkspacePane | null>(null);

/** Which column of the workspace a screen is in; null on a phone's tabs. */
export function useWorkspacePane() {
  return use(WorkspacePaneContext);
}

function Pane({
  buttonsSettled,
  children,
  closeCard,
  height,
  place,
  role,
  sidebarOver,
  sidebarShown,
  toggleSidebar,
  width,
}: WorkspacePane & {
  children: ReactNode;
  height: number;
  place?: ReturnType<typeof useCalendarPlace>;
  width: number;
}) {
  const size = useMemo(() => ({ height, width }), [height, width]);
  // Kept while its fields are, so the screen in it isn't drawn again as the
  // inspector opens and slides (40 to 50 ms a drawing for the calendar).
  const pane = useMemo(
    () => ({
      buttonsSettled,
      closeCard,
      role,
      sidebarOver,
      sidebarShown,
      toggleSidebar,
    }),
    [buttonsSettled, closeCard, role, sidebarOver, sidebarShown, toggleSidebar]
  );
  return (
    <WorkspacePaneContext value={pane}>
      <WorkspaceRoleContext value={role}>
        <PaneSizeProvider value={size}>
          <View
            onLayout={place?.onLayout}
            style={[{ height, width }, place?.position]}
          >
            <Animated.View style={[{ height, width }, place?.slide]}>
              {children}
            </Animated.View>
          </View>
        </PaneSizeProvider>
      </WorkspaceRoleContext>
    </WorkspacePaneContext>
  );
}

/**
 * A header's buttons, once a redrawn workspace's window has settled (see
 * `useButtonsSettled`); before that, none.
 */
export function SettledButtons({ children }: { children: ReactNode }) {
  return useWorkspacePane()?.buttonsSettled === false ? null : children;
}

/**
 * Shows or hides the sidebar, from the left of the calendar's header, where
 * iPad apps keep it, for a header with no `TabTitle` (which draws it before
 * the title), with `leading` after it (as `TabTitle`'s). Draws nothing
 * outside the workspace's main column.
 */
export function SidebarToggle({ leading }: { leading?: ReactElement[] }) {
  const pane = useWorkspacePane();
  if (pane?.role !== "main" || !pane.buttonsSettled) {
    return null;
  }
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel={pane.sidebarShown ? "Hide sidebar" : "Show sidebar"}
        icon="sidebar.left"
        onPress={pane.toggleSidebar}
      />
      {leading}
    </Stack.Toolbar>
  );
}

/** The account at the foot of the sidebar; a tap opens Settings. */
function SidebarFooter({ onPress }: { onPress: () => void }) {
  const user = authClient.useSession().data?.user;
  return (
    <Pressable
      accessibilityLabel="Settings"
      accessibilityRole="button"
      className="border-border flex-row items-center gap-3 border-t px-4 py-3 active:opacity-60"
      onPress={onPress}
      style={HOVER}
    >
      {user ? <Avatar image={user.image} name={user.name} size={30} /> : null}
      <Text className="flex-1 text-[15px]" numberOfLines={1}>
        {user?.name ?? "Settings"}
      </Text>
      <Icon as={Settings} className="text-muted-foreground" size={20} />
    </Pressable>
  );
}

/**
 * Whether the workspace's next drawing follows a resize: it has been drawn
 * before, or the app opened in a window too narrow for it.
 */
let drawnAfterResize = Dimensions.get("window").width < WORKSPACE_MIN_WIDTH;
/** How long the window's width holds still before it counts as settled. */
const SETTLE_MS = 50;

/**
 * False while a workspace drawn as the window resizes (narrowed to a
 * phone's width, then widened) waits for the window to stop resizing and
 * for the workspace to be drawn. A header's buttons or title set before
 * then are folded into one "•••" by iOS, and stay folded; set after, they
 * show. A timer alone ran out before the workspace was drawn once less
 * work followed the resize, and the buttons folded. The workspace the app
 * opens in is drawn at once. The wait starts once the content drawn after
 * the first drawing (`contentDrawn`) is: started sooner, it ended in that
 * drawing and drew it again.
 */
function useButtonsSettled(windowWidth: number, contentDrawn: boolean) {
  const [settled, setSettled] = useState(!drawnAfterResize);
  useEffect(() => {
    drawnAfterResize = true;
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of width starts the wait again
  useEffect(() => {
    if (settled || !contentDrawn) {
      return;
    }
    let isCancelled = false;
    const timer = setTimeout(
      () =>
        afterDrawn(() => {
          if (!isCancelled) {
            setSettled(true);
          }
        }),
      SETTLE_MS
    );
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [contentDrawn, settled, windowWidth]);
  return settled;
}

/**
 * Calls `fn` once the UI thread has drawn what it is drawing now: a layout
 * is reported before its views are drawn, and a slide started then ran on
 * the old layout.
 */
export function afterDrawn(fn: () => void) {
  scheduleOnUI(() => {
    "worklet";
    scheduleOnRN(fn);
  });
}

/** The curves of the sidebar's slides in and out. */
export const EASE_OUT = cubicBezier(0.32, 0.72, 0, 1);
const EASE_IN_OUT = cubicBezier(0.4, 0, 0.2, 1);
/** How long the sidebar's, the calendar's and the inspector's slides take. */
export const SLIDE_MS = 280;
/** How long the sidebar waits before it slides out. */
const SLIDE_OUT_DELAY_MS = 120;

/**
 * The sidebar's offset: off screen when hidden, so it isn't undrawn. Shown
 * or hidden, it slides there, and as the inspector takes its place or gives
 * it back, it slides with the calendar and the inspector. As the window
 * resizes it moves at once, as iOS moves everything. A keyframe animation
 * from where it was, started in the same drawing: a style transition
 * skipped the slide out, and a timing on the UI thread came a frame or two
 * after the calendar's new place.
 */
function useSidebarOffset({
  held,
  inspectorWidth,
  offScreen,
  overlay,
  still,
  width,
  window,
}: {
  /** The calendar waits for its new place to be drawn (`useCalendarPlace`). */
  held: boolean;
  inspectorWidth: number;
  offScreen: boolean;
  overlay: boolean;
  /** An inspector opened again after a resize: it moves at once, too. */
  still: boolean;
  width: number;
  window: { height: number; width: number };
}) {
  // Over the calendar, its shadow goes off screen too; beside it, its edge
  // keeps to the calendar's as both slide.
  const target = offScreen ? -width - (overlay ? 60 : 0) : 0;
  const now = {
    height: window.height,
    inspectorWidth,
    target,
    width: window.width,
  };
  const last = useRef(now);
  const slide = useRef<CSSAnimationKeyframes | undefined>(undefined);
  const slideFrom = useRef(0);
  // Hidden on its own, it waits where it is while the calendar is laid out
  // wider under it, then slides: started at once, that layout took the
  // slide's first 130 ms, and it showed as two frames. It eases in and out
  // then, as it starts from rest over the calendar; otherwise it eases out,
  // as the calendar and the inspector do.
  const alone = useRef(false);
  const hiding = useRef(false);
  const moved = last.current.target !== target;
  const resized =
    last.current.width !== now.width || last.current.height !== now.height;
  // It waits where it is with the calendar.
  const waits = held && moved && !resized;
  if (waits) {
    // Keeps its last slide, ended where it waits.
  } else if (
    resized ||
    (still && last.current.inspectorWidth !== inspectorWidth)
  ) {
    slide.current = undefined;
  } else if (moved) {
    slide.current = {
      from: { transform: [{ translateX: last.current.target }] },
      to: { transform: [{ translateX: target }] },
    };
    slideFrom.current = last.current.target;
    alone.current = last.current.inspectorWidth === inspectorWidth;
    hiding.current = offScreen;
  }
  if (!waits) {
    last.current = now;
  }
  // Where it slides from, with the slide's end held after it (`both`): a
  // place drawn with the slide was drawn a frame before the slide's first
  // frame, and showed as a jump.
  let place = slide.current ? slideFrom.current : target;
  if (waits) {
    place = last.current.target;
  }
  return {
    animationDelay: alone.current && hiding.current ? SLIDE_OUT_DELAY_MS : 0,
    animationDuration: SLIDE_MS,
    animationFillMode: "both" as const,
    animationName: slide.current,
    animationTimingFunction: alone.current ? EASE_IN_OUT : EASE_OUT,
    transform: [{ translateX: place }],
  };
}

/** A slide from `from` points over to where a view is laid out. */
export function shiftFrom(from: number): CSSAnimationKeyframes {
  return {
    from: { transform: [{ translateX: from }] },
    to: { transform: [{ translateX: 0 }] },
  };
}

/**
 * `inspectorOverWidthAtom`: known before an inspector opens, so its column
 * is laid out once. Only with the calendar the window's width (the sidebar
 * hidden, or drawn over it): with the sidebar beside, the inspector takes
 * its place or narrows the calendar. Upright on a 13-inch iPad, the
 * column, 304 pt, cut Saturday in two; it covers three days whole instead,
 * 418 pt, and on an iPad mini three of five, 413 pt. Never narrower than
 * the sidebar: a page needs about a phone's width.
 */
function inspectorOverWidth({
  besideWidth,
  daysShown,
  windowWidth,
}: {
  besideWidth: number;
  daysShown: number;
  windowWidth: number;
}) {
  const width = sidebarWidth(windowWidth);
  const days = Math.min(daysShown, dayCapacity(windowWidth, MIN_DAY_SHOWN_PT));
  if (
    besideWidth > 0 ||
    dayCapacity(windowWidth - width, MIN_DAY_SHOWN_PT) >= days
  ) {
    return null;
  }
  const dayWidth = (windowWidth - TIME_GUTTER_WIDTH_PT) / days;
  const daysLeft = Math.floor(
    (windowWidth - width - TIME_GUTTER_WIDTH_PT) / dayWidth
  );
  return Math.round(windowWidth - TIME_GUTTER_WIDTH_PT - daysLeft * dayWidth);
}

/**
 * Where the open inspector is (`inspectorPlaceAtom`). Where it doesn't take
 * the sidebar's place (the sidebar beside the calendar is as wide as
 * before it opened), it narrows the calendar, unless its days would then be
 * narrower than beside the sidebar: then it is drawn over the calendar, as
 * the sidebar is on an iPad mini. Upright with the sidebar hidden, a
 * narrowed week read "Flight / to / SFO", one word a line.
 */
function useInspectorPlace({
  besideWidth,
  daysShown,
  inspectorWidth,
  windowWidth,
}: {
  besideWidth: number;
  daysShown: number;
  inspectorWidth: number;
  windowWidth: number;
}) {
  const [besideClosed, setBesideClosed] = useState(besideWidth);
  if (inspectorWidth === 0 && besideClosed !== besideWidth) {
    setBesideClosed(besideWidth);
  }
  const calendarClosed = windowWidth - besideWidth;
  let place: "beside" | "narrows" | "over" = "beside";
  if (inspectorWidth > 0 && besideWidth === besideClosed) {
    const daysBeside = dayCapacity(
      calendarClosed - inspectorWidth,
      MIN_DAY_SHOWN_PT
    );
    const daysClosed = Math.min(
      daysShown,
      dayCapacity(calendarClosed, MIN_DAY_SHOWN_PT)
    );
    place = daysBeside < daysClosed ? "over" : "narrows";
  }
  const setPlace = useSetAtom(inspectorPlaceAtom);
  useEffect(() => setPlace(place), [place, setPlace]);
  // As it was closed: the sidebar beside gives way to an inspector that
  // takes its place, which is then the sidebar's width.
  const overWidth = inspectorOverWidth({
    besideWidth: besideClosed,
    daysShown,
    windowWidth,
  });
  const setOverWidth = useSetAtom(inspectorOverWidthAtom);
  useEffect(() => setOverWidth(overWidth), [overWidth, setOverWidth]);
  // The calendar's width: under a column drawn over it, as before it opened.
  return place === "over" ? calendarClosed : calendarClosed - inspectorWidth;
}

/**
 * The calendar's place: right of the sidebar beside it, from the window's
 * left, not the right of a workspace whose width the stack sets a commit
 * after the inspector opens. As the inspector opens or closes where the
 * calendar keeps its width, as where it takes the sidebar's place, the
 * calendar moves over by the sidebar's width, and slides there with the
 * sidebar and the inspector instead of jumping. It waits where it was until
 * its new place is drawn: opened, until the inspector slides
 * (`InspectorMotionContext`); closed, until its own `onLayout`. A slide
 * started in the drawing that moved it ran on the old place. Where its
 * width changes it is laid out again, which a slide would run ahead of, and
 * an inspector opened again after a resize doesn't slide. Narrowed for the
 * inspector (on its side, the sidebar hidden), it is drawn narrower at once but
 * stretched to its old width, then eases to its own as the inspector slides
 * in, its right edge on the inspector's: the week snapped narrower, and the
 * inspector slid into the room left.
 */
function useCalendarPlace({
  besideWidth,
  calendarWidth,
  inspectorWidth,
}: {
  besideWidth: number;
  calendarWidth: number;
  inspectorWidth: number;
}) {
  const [last, setLast] = useState({
    besideWidth,
    calendarWidth,
    inspectorWidth,
  });
  const [kept, setSlide] = useState<{
    from: number;
    keyframes?: CSSAnimationKeyframes;
  }>();
  const [keptSqueeze, setSqueeze] = useState<{
    from: number;
    keyframes?: CSSAnimationKeyframes;
  }>();
  const motion = use(InspectorMotionContext);
  // Set from this render on, so the sidebar's offset waits in it too.
  let slide = kept;
  let squeeze = keptSqueeze;
  if (
    last.besideWidth !== besideWidth ||
    last.calendarWidth !== calendarWidth ||
    last.inspectorWidth !== inspectorWidth
  ) {
    const from = last.besideWidth - besideWidth;
    slide =
      from !== 0 &&
      last.inspectorWidth !== inspectorWidth &&
      last.calendarWidth === calendarWidth &&
      motion !== "still"
        ? { from }
        : undefined;
    squeeze =
      from === 0 &&
      inspectorWidth > last.inspectorWidth &&
      calendarWidth < last.calendarWidth &&
      motion !== "still"
        ? { from: last.calendarWidth / calendarWidth }
        : undefined;
    setLast({ besideWidth, calendarWidth, inspectorWidth });
    setSlide(slide);
    setSqueeze(squeeze);
  }
  if (squeeze && !squeeze.keyframes && motion === "sliding") {
    squeeze = {
      from: squeeze.from,
      keyframes: {
        from: { transform: [{ scaleX: squeeze.from }] },
        to: { transform: [{ scaleX: 1 }] },
      },
    };
    setSqueeze(squeeze);
  }
  // Opened, it slides as the inspector does.
  if (slide && !slide.keyframes && slide.from > 0 && motion === "sliding") {
    slide = { from: slide.from, keyframes: shiftFrom(slide.from) };
    setSlide(slide);
  }
  // Where it waits, from its new place.
  const waiting = slide?.keyframes ? undefined : slide?.from;
  return {
    held: waiting !== undefined,
    still: motion === "still",
    // Closed, it slides once its new place is drawn.
    onLayout: () => {
      if (waiting !== undefined && waiting < 0) {
        afterDrawn(() =>
          setSlide({ from: waiting, keyframes: shiftFrom(waiting) })
        );
      }
    },
    position: { left: besideWidth, position: "absolute" as const, top: 0 },
    // Where it slides from, with the slide's end held after it (see
    // `useSidebarOffset`).
    slide: {
      animationDuration: SLIDE_MS,
      animationFillMode: "both" as const,
      animationName: slide?.keyframes ?? squeeze?.keyframes,
      animationTimingFunction: EASE_OUT,
      transform: squeeze
        ? [{ scaleX: squeeze.from }]
        : [{ translateX: slide?.from ?? 0 }],
      transformOrigin: "left",
    },
  };
}

/**
 * Whether the sidebar is shown, where, and its button. Beside the calendar
 * it is shown until hidden while the days chosen still fit beside it. Where
 * they don't (an iPad upright with a week, a narrowed window) it is hidden
 * until asked for, then sits beside the days that fit, as on the web, or is
 * drawn over the calendar where fewer than three would. The inspector takes
 * its place where the two would leave the calendar fewer days than it
 * shows, so the days stay put; it can still be shown beside the inspector,
 * until that closes. A day shown alone keeps the sidebar as its days had
 * it: counted as one day, it came out beside the day on an iPad upright.
 */
function useSidebar(windowWidth: number, inspectorWidth: number) {
  const daysShown = useAtomValue(visibleDaysCountAtom);
  const daysChosen = useAtomValue(dayFocusAtom)?.count ?? daysShown;
  const width = sidebarWidth(windowWidth);
  const daysBeside = dayCapacity(windowWidth - width);
  const crowded = daysBeside < daysChosen;
  // Hidden, it stays drawn, so its list and scroll are there when it's back.
  const [shownBeside, setShownBeside] = useState(true);
  // Widened from the Tasks tab, it starts shown, so the list stays in view.
  const store = useStore();
  const [shownCrowded, setShownCrowded] = useState(() =>
    store.get(onTasksTabAtom)
  );
  if (shownCrowded && !crowded) {
    setShownCrowded(false);
  }
  const givesWay =
    inspectorWidth > 0 &&
    dayCapacity(windowWidth - inspectorWidth - width) <
      Math.min(daysChosen, daysBeside);
  const [shownBesideInspector, setShownBesideInspector] = useState(false);
  if (shownBesideInspector && !givesWay) {
    setShownBesideInspector(false);
  }
  // A task picked up in the sidebar drawn over the calendar is carried
  // over the calendar: the sidebar goes.
  const [carried, setCarried] = useState(false);
  // Brought out over the calendar by a block carried to its left edge.
  const [revealed, setRevealed] = useState(false);
  const hiding = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hiding.current), []);
  if (revealed && !crowded) {
    setRevealed(false);
  }
  let shown = crowded ? shownCrowded : shownBeside;
  let setShown = crowded ? setShownCrowded : setShownBeside;
  if (givesWay) {
    shown = shownBesideInspector;
    setShown = setShownBesideInspector;
  }
  const visible = shown || revealed;
  // Brought out by a carried block it is drawn over, so the calendar
  // doesn't move under the block. Given way to the inspector it is hidden
  // beside the calendar, as on its side, so opening and closing the
  // inspector upright slides it the same way.
  const overlay =
    crowded &&
    (!(shown || givesWay) ||
      (visible &&
        dayCapacity(windowWidth - inspectorWidth - width) <
          MIN_DAYS_BESIDE_SIDEBAR));
  // Where a block carried off the calendar is over the sidebar: the
  // sidebar shown, or the strip that brings out a hidden one.
  let dropEdge = visible ? width : 0;
  if (overlay && !visible) {
    dropEdge = EDGE_DROP_WIDTH;
  }
  // A header button keeps the handler it was first drawn with, so the one
  // given out is the same each time and toggles what is current.
  const setShownNow = useRef(setShown);
  setShownNow.current = setShown;
  const toggle = useCallback(() => setShownNow.current((was) => !was), []);
  return {
    carried: overlay && carried,
    dropEdge,
    onHolding: (holding: boolean) => {
      setCarried(holding);
      if (holding && overlay) {
        setShown(false);
      }
    },
    overlay,
    reveal: (over: boolean, letGo: boolean) => {
      clearTimeout(hiding.current);
      if (letGo) {
        // The task's new row shows before the sidebar goes.
        hiding.current = setTimeout(() => setRevealed(false), REVEAL_LINGER_MS);
        return;
      }
      setRevealed(over);
    },
    revealed,
    toggle,
    visible,
  };
}

/**
 * Shown over the sidebar while a task's block is dragged onto it from the
 * calendar: letting go there takes the task off the calendar.
 */
function SidebarDropHighlight({ list }: { list: string }) {
  const drop = useSidebarDrop();
  const over = drop?.over;
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(over?.get() ? 1 : 0, { duration: 120 }),
  }));
  // Its label sits in the middle, as a drop area's does: at the foot it
  // covered the account row's name. The rows under it are veiled, so the
  // label isn't read as over one of them.
  return (
    <Animated.View
      className="border-primary/40 bg-background/90 absolute inset-2 items-center justify-center rounded-2xl border-2"
      pointerEvents="none"
      style={style}
    >
      <View className="bg-primary rounded-full px-4 py-2">
        <Text className="font-sans-medium text-primary-foreground text-[15px]">
          {list === "today" ? "Today, without a time" : "Take off the calendar"}
        </Text>
      </View>
    </Animated.View>
  );
}

/**
 * The sidebar's column, always placed over the workspace's left edge: the
 * calendar beside it is narrowed to leave it room, or not when it is over
 * the calendar (`overlay`). Its offset is `useSidebarOffset`'s.
 */
function sidebarStyle({
  dark,
  overlay,
  width,
}: {
  dark: boolean;
  overlay: boolean;
  width: number;
}) {
  return [
    {
      borderRightWidth: StyleSheet.hairlineWidth,
      bottom: 0,
      left: 0,
      position: "absolute" as const,
      top: 0,
      width,
    },
    // Over the dimmed calendar a shadow cast to its right sets it apart. In
    // dark mode, where a shadow barely shows, it is raised to the cards'
    // lighter grey, as iOS raises what is over the page, with a light ring.
    overlay &&
      (dark
        ? {
            backgroundColor: THEME.dark.card,
            boxShadow: "0 0 0 1px rgba(255,255,255,0.1)",
          }
        : { boxShadow: "12px 0 40px rgba(0,0,0,0.25)" }),
  ];
}

/** How long a sidebar brought out for a drop stays after the drop. */
const REVEAL_LINGER_MS = 700;
/** The strip at the calendar's left that brings out a hidden sidebar. */
const EDGE_DROP_WIDTH = 56;

/**
 * While the sidebar is hidden over a narrow calendar and a task's block is
 * held: a strip at the calendar's left edge. Carried there, the block
 * brings the sidebar out over the calendar to be let go on (`onOver`), as
 * an iPad app's sidebar comes out for a drag; carried off it, the sidebar
 * goes again.
 */
function SidebarEdgeDrop({
  onOver,
  revealed,
  sidebarWidth: width,
}: {
  /** `letGo`: no longer over it because the block was let go on it. */
  onOver: (over: boolean, letGo: boolean) => void;
  revealed: boolean;
  sidebarWidth: number;
}) {
  const drop = useSidebarDrop();
  const over = drop?.over;
  const finger = drop?.finger;
  useAnimatedReaction(
    () => over?.get() ?? false,
    (now, was) => {
      if (was !== null && now !== was) {
        // Carried off it, the finger is past its edge; let go, on it.
        const letGo = !now && (finger?.get().x ?? width) < width;
        scheduleOnRN(onOver, now, letGo);
      }
    }
  );
  if (!drop?.held || revealed) {
    return null;
  }
  return (
    <Animated.View
      className="border-primary/40 bg-primary/10 absolute top-0 bottom-0 left-0 items-center justify-center border-r-2"
      entering={FadeIn.duration(120)}
      pointerEvents="none"
      style={{ width: EDGE_DROP_WIDTH }}
    >
      <Icon as={PanelLeft} className="text-primary" size={22} />
    </Animated.View>
  );
}

/** Settings, in a card over the workspace, kept drawn while closed. */
function SettingsCard({
  children,
  height,
  onClose,
  open,
  width,
}: {
  children: ReactNode;
  height: number;
  onClose: () => void;
  open: boolean;
  width: number;
}) {
  return (
    <View
      pointerEvents={open ? "auto" : "none"}
      style={[StyleSheet.absoluteFill, { opacity: open ? 1 : 0 }]}
    >
      {open ? (
        <Animated.View
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(120)}
          style={StyleSheet.absoluteFill}
        >
          <Pressable
            accessibilityLabel="Close settings"
            className="flex-1 bg-black/30"
            onPress={onClose}
          />
        </Animated.View>
      ) : null}
      <View
        className="absolute items-center justify-center"
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          className="bg-background overflow-hidden rounded-3xl"
          entering={ZoomIn.duration(180)}
          style={{ boxShadow: "0 20px 60px rgba(0,0,0,0.25)", height, width }}
        >
          {children}
        </Animated.View>
      </View>
    </View>
  );
}

/** The menu bar's sidebar item says what it will do. */
function useSidebarItemTitle(shown: boolean) {
  useShortcutStates({
    sidebar: { title: shown ? "Hide Sidebar" : "Show Sidebar" },
  });
}

function WorkspaceContent({
  actions,
  descriptors,
  state,
}: NavigatorContentProps<object>) {
  // Drawn afresh (the window widened from a phone's width), the sidebar's
  // list comes the drawing after the rest, so iOS's resize fades into the
  // workspace, not the phone's layout held at the new size.
  const listDrawn = useDeferredValue(true, false);
  const window = useWindowDimensions();
  // An open inspector takes the window's right.
  const inspectorWidth = useInspectorWidth();
  const width = window.width - inspectorWidth;
  const keyOf = (name: string) =>
    state.routes.find((route) => route.name === name)?.key;
  // Each column's screen, drawn again only when the navigator's are.
  const scenes = useMemo(
    () =>
      new Map(
        Object.entries(descriptors).map(([key, descriptor]) => [
          key,
          descriptor.render(),
        ])
      ),
    [descriptors]
  );
  const tasksKey = keyOf("(tasks)");
  const calendarKey = keyOf("(calendar)");
  const settingsKey = keyOf("(settings)");
  const focused = state.routes[state.index]?.name;
  // Settings is drawn from its first opening on, so a page opened in it is
  // still there the next time.
  const [settingsDrawn, setSettingsDrawn] = useState(false);
  if (focused === "(settings)" && !settingsDrawn) {
    setSettingsDrawn(true);
  }
  const closeCard = useCallback(
    () => actions.navigate("(calendar)"),
    [actions]
  );
  // A tab not yet opened is only a placeholder, which draws nothing. Both
  // columns show from the start, so the calendar is opened at once.
  const calendarIsPlaceholder = calendarKey === "(calendar)";
  useEffect(() => {
    if (calendarIsPlaceholder) {
      actions.navigate("(calendar)");
    }
  }, [actions, calendarIsPlaceholder]);
  const sideWidth = sidebarWidth(window.width);
  // The sidebar gives way to an inspector in the render that draws it, so
  // opening one changes the layout once.
  const sidebar = useSidebar(window.width, inspectorWidth);
  const { isDarkColorScheme } = useColorScheme();
  const sidebarVisible = sidebar.visible;
  const toggleSidebar = sidebar.toggle;
  const overlay = sidebar.overlay;
  const buttonsSettled = useButtonsSettled(window.width, listDrawn);
  const besideWidth = sidebarVisible && !overlay ? sideWidth : 0;
  const daysShown = useAtomValue(visibleDaysCountAtom);
  const calendarWidth = useInspectorPlace({
    besideWidth,
    daysShown,
    inspectorWidth,
    windowWidth: window.width,
  });
  const calendarPlace = useCalendarPlace({
    besideWidth,
    calendarWidth,
    inspectorWidth,
  });
  const sidebarOffset = useSidebarOffset({
    // As the inspector closes it doesn't wait with the calendar: waiting, it
    // came in two frames behind it and left a gap; at once, a little ahead,
    // over the calendar's edge.
    held: calendarPlace.held && inspectorWidth > 0,
    inspectorWidth,
    offScreen: !sidebarVisible || sidebar.carried,
    overlay,
    still: calendarPlace.still,
    width: sideWidth,
    window,
  });
  const footerHeight = 57;
  const list = useAtomValue(pickedListAtom);
  const cardWidth = Math.min(CARD_MAX_WIDTH, width - 64);
  const cardHeight = Math.min(CARD_MAX_HEIGHT, window.height - 96);
  useShortcuts({
    close: () => {
      if (focused === "(settings)") {
        closeCard();
      }
    },
    settings: () => actions.navigate("(settings)"),
    "show-sidebar": () => {
      if (!sidebarVisible) {
        toggleSidebar();
      }
    },
    sidebar: toggleSidebar,
  });
  useSidebarItemTitle(sidebarVisible);

  return (
    <TaskDragProvider
      list={list}
      onHolding={sidebar.onHolding}
      sidebarEdge={sidebar.dropEdge}
    >
      {/* The sidebar comes last, so it is drawn over the calendar when it
          overlays it. */}
      <View className="bg-background flex-1">
        {calendarKey ? (
          <Pane
            buttonsSettled={buttonsSettled}
            closeCard={closeCard}
            height={window.height}
            place={calendarPlace}
            role="main"
            sidebarOver={overlay}
            sidebarShown={sidebarVisible}
            toggleSidebar={toggleSidebar}
            width={calendarWidth}
          >
            {scenes.get(calendarKey)}
          </Pane>
        ) : null}
        {overlay ? (
          <SidebarEdgeDrop
            onOver={sidebar.reveal}
            revealed={sidebar.revealed}
            sidebarWidth={sideWidth}
          />
        ) : null}
        {overlay && sidebarVisible ? (
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={StyleSheet.absoluteFill}
          >
            <Pressable
              accessibilityLabel="Hide sidebar"
              className="flex-1 bg-black/20 dark:bg-black/50"
              onPress={toggleSidebar}
            />
          </Animated.View>
        ) : null}
        {/* Hidden, it is moved off screen, not undrawn: a header laid out
            with no room folds its buttons into its menu for good. While a
            task is carried from it over the calendar it is off screen too,
            still under the finger so the drag goes on. */}
        <Animated.View
          accessibilityElementsHidden={!sidebarVisible}
          className="border-border bg-sidebar"
          importantForAccessibility={
            sidebarVisible ? "auto" : "no-hide-descendants"
          }
          pointerEvents={sidebarVisible || sidebar.carried ? "auto" : "none"}
          style={[
            sidebarStyle({
              dark: isDarkColorScheme,
              overlay,
              width: sideWidth,
            }),
            sidebarOffset,
          ]}
        >
          {tasksKey ? (
            <View className="flex-row">
              <ListRail />
              <Pane
                buttonsSettled={buttonsSettled}
                closeCard={closeCard}
                height={window.height - footerHeight}
                role="sidebar"
                sidebarOver={overlay}
                sidebarShown={sidebarVisible}
                toggleSidebar={toggleSidebar}
                width={sideWidth - RAIL_WIDTH}
              >
                {listDrawn ? scenes.get(tasksKey) : null}
              </Pane>
            </View>
          ) : null}
          <SidebarFooter onPress={() => actions.navigate("(settings)")} />
          <SidebarDropHighlight list={list} />
        </Animated.View>
        {settingsKey && settingsDrawn ? (
          <SettingsCard
            height={cardHeight}
            onClose={closeCard}
            open={focused === "(settings)"}
            width={cardWidth}
          >
            <Pane
              buttonsSettled={buttonsSettled}
              closeCard={closeCard}
              height={cardHeight}
              role="card"
              sidebarOver={overlay}
              sidebarShown={sidebarVisible}
              toggleSidebar={toggleSidebar}
              width={cardWidth}
            >
              {settingsKey ? scenes.get(settingsKey) : null}
            </Pane>
          </SettingsCard>
        ) : null}
      </View>
    </TaskDragProvider>
  );
}

/**
 * The tabs' routes laid out for a wide window: the task list in a sidebar
 * beside the calendar, as on the web, and Settings in a card over them.
 * The routes are the phone's tabs, so every link opens the same place.
 */
export const Workspace = createStandardRouterNavigator(
  WorkspaceContent,
  TabRouter,
  {
    processDescriptors: appendMissingPlaceholderTabDescriptors,
    processState: appendMissingPlaceholderTabRoutes,
  }
);
