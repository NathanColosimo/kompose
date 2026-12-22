import type { Href, NavigatorContentProps } from "expo-router";
import {
  createStandardRouterNavigator,
  TabRouter,
  useRouter,
} from "expo-router";
// Expo Router's own tabs add the tabs not yet opened to the state this way,
// so each column has its route before it is first navigated to.
import {
  appendMissingPlaceholderTabDescriptors,
  appendMissingPlaceholderTabRoutes,
} from "expo-router/build/standard-navigation/appendMissingPlaceholderTabRoutes";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom } from "jotai";
import { Settings } from "lucide-react-native";
import type { ReactElement, ReactNode } from "react";
import {
  createContext,
  use,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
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
  FadeIn,
  FadeOut,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { LIFTED_RIM_DARK } from "@/components/calendar/calendar-blocks";
import {
  blockDraggingAtom,
  WorkspaceEdgesContext,
} from "@/components/calendar/drag-session";
import { carriedOverTrayAtom } from "@/components/calendar/task-tray";
import { Avatar } from "@/components/settings/settings-list";
import { pickedListAtom, taskSearchAtom } from "@/components/tasks/picked-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { NoticeHost } from "@/components/ui/undo-notice";
import { authClient } from "@/lib/auth-client";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_IN_OUT_CSS } from "@/lib/easing";
import type { WorkspaceRole } from "@/lib/layout";
import {
  HOVER,
  InspectorOpenContext,
  InspectorOverContext,
  PaneSizeContext,
  SLIDE_MS,
  WORKSPACE_MIN_WIDTH,
  WorkspaceRoleContext,
} from "@/lib/layout";
import { CalendarsPopover } from "./bar-popover";
import { ListRail, RAIL_WIDTH } from "./list-rail";
import { useShortcuts } from "./shortcuts";
import { SidebarDropArea, sidebarDropAtom } from "./sidebar-tray";

/** The sidebar's list, beside the rail of lists at its left. */
const LIST_WIDTH = 340;
/** In a window narrower than this (an iPad upright) the list is narrower. */
const NARROW_WINDOW_WIDTH = 900;
const NARROW_LIST_WIDTH = 308;
/**
 * The least room the calendar keeps beside the sidebar. With less (an
 * upright iPad mini or 11-inch iPad), the sidebar is drawn over it.
 */
const MIN_CALENDAR_BESIDE_SIDEBAR = 540;
/**
 * The least of the calendar in view between the sidebar and an open page.
 * With less (an open iPhone Duo on its side), the page covered every button
 * of the calendar's bar.
 */
const MIN_CALENDAR_BETWEEN = 200;
/** The account row at the foot of the sidebar. */
const FOOTER_HEIGHT = 57;
/** The settings card, centred over the workspace. */
const CARD_MAX_WIDTH = 620;
const CARD_MAX_HEIGHT = 660;
/** How wide a notice is over the calendar, at most. */
const NOTICE_MAX_WIDTH = 480;

/** The sidebar's width, the rail's included; the inspector is as wide. */
export function sidebarWidth(windowWidth: number) {
  return (
    RAIL_WIDTH +
    (windowWidth < NARROW_WINDOW_WIDTH ? NARROW_LIST_WIDTH : LIST_WIDTH)
  );
}

/**
 * A window too narrow for the calendar beside the sidebar: the sidebar and
 * the inspector are drawn over the calendar.
 */
function isNarrowWindow(windowWidth: number) {
  return windowWidth - sidebarWidth(windowWidth) < MIN_CALENDAR_BESIDE_SIDEBAR;
}

/** A slide from `from` points over to `to`, by default where it is laid out. */
export function shiftFrom(from: number, to = 0): CSSAnimationKeyframes {
  return {
    from: { transform: [{ translateX: from }] },
    to: { transform: [{ translateX: to }] },
  };
}

/**
 * The calendar's offset from the window's left edge. It slides there when
 * it moves over with its width kept (the inspector taking the sidebar's
 * place, or giving it back), with the sidebar and the inspector. A move that
 * changes its width is laid out again at once. An offset, not `left`, as for
 * the sidebar: the slide was drawn a frame before the new `left`, and the
 * calendar showed a sidebar's width out of place.
 */
function useCalendarOffset(left: number, width: number) {
  const [last, setLast] = useState({ left, width });
  const [slide, setSlide] = useState<{
    from: number;
    keyframes: CSSAnimationKeyframes;
  }>();
  let shown = slide;
  if (last.left !== left || last.width !== width) {
    shown =
      last.width === width
        ? { from: last.left, keyframes: shiftFrom(last.left, left) }
        : undefined;
    setLast({ left, width });
    setSlide(shown);
  }
  return {
    animationDuration: SLIDE_MS,
    animationFillMode: "both" as const,
    animationName: shown?.keyframes,
    animationTimingFunction: EASE_IN_OUT_CSS,
    transform: [{ translateX: shown?.from ?? left }],
  };
}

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

/**
 * Gives the page opened next the sidebar's place; null on a phone. Not in
 * the pane, whose changes would draw the calendar again as a slide starts.
 */
export const MakeWayContext = createContext<(() => void) | null>(null);

/** Opens a page from the calendar: in the workspace, in the sidebar's place. */
export function useCalendarPush() {
  const router = useRouter();
  const makeWay = use(MakeWayContext);
  return useCallback(
    (href: Href) => {
      makeWay?.();
      router.push(href);
    },
    [makeWay, router]
  );
}

function Pane({
  children,
  height,
  left,
  pane,
  width,
}: {
  children: ReactNode;
  height: number;
  /** Where it is in the workspace; in the flow of its parent without. */
  left?: number;
  pane: WorkspacePane;
  width: number;
}) {
  const size = useMemo(() => ({ height, width }), [height, width]);
  const offset = useCalendarOffset(left ?? 0, width);
  return (
    <WorkspacePaneContext value={pane}>
      <WorkspaceRoleContext value={pane.role}>
        <PaneSizeContext value={size}>
          <Animated.View
            style={[
              { height, width },
              left === undefined ? null : [{ position: "absolute" }, offset],
            ]}
          >
            {children}
          </Animated.View>
        </PaneSizeContext>
      </WorkspaceRoleContext>
    </WorkspacePaneContext>
  );
}

/**
 * The button that shows or hides the sidebar, where iPad apps keep it: at
 * the left of the calendar's header, and of the sidebar's while it is drawn
 * over the calendar. Null elsewhere. Drawn in the bar's left items, before
 * the title (`TabTitle`).
 */
export function useSidebarButton() {
  const pane = useWorkspacePane();
  if (
    !(
      pane?.buttonsSettled &&
      (pane.role === "main" || (pane.role === "sidebar" && pane.sidebarOver))
    )
  ) {
    return null;
  }
  return (
    <Stack.Toolbar.Button
      accessibilityLabel={pane.sidebarShown ? "Hide sidebar" : "Show sidebar"}
      icon="sidebar.left"
      onPress={pane.toggleSidebar}
    />
  );
}

/**
 * The sidebar's button and `leading` after it, for a header with no
 * `TabTitle` (the calendar's agenda). Draws nothing outside the workspace's
 * main column.
 */
export function SidebarToggle({ leading }: { leading: ReactElement[] }) {
  const button = useSidebarButton();
  if (useWorkspacePane()?.role !== "main" || !button) {
    return null;
  }
  return (
    <Stack.Toolbar placement="left">
      {button}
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
      style={[HOVER, { height: FOOTER_HEIGHT }]}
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
 * Calls `fn` once the UI thread has drawn what it is drawing now: a layout
 * is reported before its views are drawn.
 */
export function afterDrawn(fn: () => void) {
  scheduleOnUI(() => {
    "worklet";
    scheduleOnRN(fn);
  });
}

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
 * Hidden beside the calendar alone, the sidebar waits this long before it
 * slides out: started at once, the calendar's layout wider under it took the
 * slide's first 130 ms, and it showed as two frames.
 */
const SLIDE_OUT_DELAY_MS = 120;

/**
 * The sidebar's offset: off screen when hidden, so it isn't undrawn. Shown
 * or hidden, it slides there; as the window resizes it moves at once, as
 * iOS moves everything. A keyframe animation from where it was, started in
 * the same drawing: a style transition skipped the slide out.
 */
function useSidebarOffset({
  hidden,
  overlay,
  widensCalendar,
  width,
  window,
}: {
  hidden: boolean;
  overlay: boolean;
  /** Hidden, it leaves the calendar its room; a page open takes it instead. */
  widensCalendar: boolean;
  width: number;
  window: { height: number; width: number };
}) {
  // Over the calendar, its shadow goes off screen too.
  const target = hidden ? -width - (overlay ? 60 : 0) : 0;
  const now = { height: window.height, target, width: window.width };
  const [last, setLast] = useState(now);
  const [slide, setSlide] = useState<{
    delay: number;
    from: number;
    keyframes: CSSAnimationKeyframes;
  }>();
  let shown = slide;
  const resized = last.width !== now.width || last.height !== now.height;
  if (resized || last.target !== target) {
    shown = resized
      ? undefined
      : {
          delay: hidden && widensCalendar ? SLIDE_OUT_DELAY_MS : 0,
          from: last.target,
          keyframes: shiftFrom(last.target, target),
        };
    setLast(now);
    setSlide(shown);
  }
  // Where it slides from, with the slide's end held after it (`both`): a
  // place drawn with the slide was drawn a frame before the slide's first
  // frame, and showed as a jump.
  return {
    animationDelay: shown?.delay ?? 0,
    animationDuration: SLIDE_MS,
    animationFillMode: "both" as const,
    animationName: shown?.keyframes,
    animationTimingFunction: EASE_IN_OUT_CSS,
    transform: [{ translateX: shown?.from ?? target }],
  };
}

/**
 * Whether the sidebar is shown, and where, and whether an open page lies
 * over the calendar. With a page open, or in a narrow window, the sidebar
 * keeps a choice of its own (`shownTight`): an open page leaves it as it is
 * and lies over the calendar's right side, and one opened from the calendar
 * takes its place. The calendar keeps its width in both. Where all three fit
 * side by side, they are. A task carried to the calendar's left edge brings
 * a hidden sidebar out (`revealed`).
 */
export function useSidebar({
  inspectorOpen,
  pageKey,
  windowWidth,
}: {
  inspectorOpen: boolean;
  /** The page in the inspector, from before it is open (`inspectorOpen`). */
  pageKey: string | undefined;
  windowWidth: number;
}) {
  const isNarrow = isNarrowWindow(windowWidth);
  const between = windowWidth - 2 * sidebarWidth(windowWidth);
  const isOver = isNarrow || (inspectorOpen && between < MIN_CALENDAR_BETWEEN);
  const isTight = isNarrow || inspectorOpen;
  const [shownBeside, setShownBeside] = useState(true);
  const [shownTight, setShownTight] = useState(false);
  const chosen = isTight ? shownTight : shownBeside;
  const [makesWay, setMakesWay] = useState(false);
  const [lastKey, setLastKey] = useState(pageKey);
  if (lastKey !== pageKey) {
    setLastKey(pageKey);
    setMakesWay(false);
    if (isNarrow || pageKey) {
      const hasRoom = isOver || between >= MIN_CALENDAR_BETWEEN;
      setShownTight(chosen && hasRoom && !makesWay);
    } else {
      setShownBeside(shownBeside || shownTight);
      setShownTight(false);
    }
  }
  const dragging = useAtomValue(blockDraggingAtom);
  // Not on the hold: a row let go where it was stays in view.
  const isCarriedOut = !useAtomValue(carriedOverTrayAtom);
  if (isCarriedOut && isOver && shownTight) {
    setShownTight(false);
  }
  const isTaskOver = useAtomValue(sidebarDropAtom) === "over";
  const revealed = !chosen && isTaskOver;
  const toggle = useCallback(
    () => (isTight ? setShownTight : setShownBeside)((was) => !was),
    [isTight]
  );
  return {
    dragging,
    makeWay: () => setMakesWay(true),
    overlay: isOver || revealed,
    /** An open page lies over the calendar, not beside it. */
    pageOver:
      isNarrow ||
      (shownTight && !isOver && between < MIN_CALENDAR_BESIDE_SIDEBAR),
    shown: chosen || revealed,
    toggle,
  };
}

/** The sidebar, kept by the inspector: a page lies beside or over the calendar by it. */
export const SidebarContext = createContext<ReturnType<
  typeof useSidebar
> | null>(null);

function useKeptSidebar() {
  const sidebar = use(SidebarContext);
  if (!sidebar) {
    throw new Error("The workspace needs the inspector's stack around it");
  }
  return sidebar;
}

/**
 * What sets a surface over the workspace apart: a shadow, and in dark
 * mode, where a shadow barely shows, the rim a lifted block has.
 */
export function lifted(isDark: boolean, shadow: string) {
  return isDark
    ? { outlineColor: LIFTED_RIM_DARK, outlineWidth: 1 }
    : { boxShadow: shadow };
}

/**
 * Settings, in a card over the workspace, kept drawn while closed, centred
 * left of an inspector `right` points wide.
 */
function SettingsCard({
  children,
  height,
  onClose,
  open,
  right,
  width,
}: {
  children: ReactNode;
  height: number;
  onClose: () => void;
  open: boolean;
  right: number;
  width: number;
}) {
  const { isDarkColorScheme } = useColorScheme();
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
        style={[StyleSheet.absoluteFill, { right }]}
      >
        <View
          className="bg-background overflow-hidden rounded-3xl"
          style={[
            { height, width },
            lifted(isDarkColorScheme, "0 20px 60px rgba(0,0,0,0.25)"),
          ]}
        >
          {children}
        </View>
      </View>
    </View>
  );
}

function useWorkspaceShortcuts(
  sidebar: { overlay: boolean; shown: boolean; toggle: () => void },
  settings: { close: () => void; isOpen: boolean }
) {
  const setPicked = useSetAtom(pickedListAtom);
  const setTaskSearch = useSetAtom(taskSearchAtom);
  // As the rail picks a list: a search left in the sidebar ends.
  const showList = (list: string) => () => {
    setPicked(list);
    setTaskSearch(null);
  };
  useShortcuts({
    inbox: showList("inbox"),
    // The event composer opens in the calendar, under a sidebar over it.
    "new-event": () => {
      if (sidebar.overlay && sidebar.shown) {
        sidebar.toggle();
      }
    },
    sidebar: sidebar.toggle,
    today: showList("today"),
  });
  useShortcuts(
    settings.isOpen ? { close: settings.close } : {},
    settings.isOpen
  );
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

  const { isDarkColorScheme } = useColorScheme();
  const sideWidth = sidebarWidth(window.width);
  const inspectorOpen = use(InspectorOpenContext);
  const inspectorOver = use(InspectorOverContext);
  const sidebar = useKeptSidebar();
  const buttonsSettled = useButtonsSettled(window.width, listDrawn);
  const besideWidth = sidebar.shown && !sidebar.overlay ? sideWidth : 0;
  const inspectorWidth = inspectorOpen ? sideWidth : 0;
  // What the sidebar and the inspector leave in view of the calendar.
  const shownWidth = window.width - besideWidth - inspectorWidth;
  const calendarWidth = shownWidth + inspectorOver;
  const edges = useSharedValue({ inspectorLeft: 0, sidebarRight: 0 });
  const inspectorLeft = window.width - inspectorWidth;
  const sidebarRight = sidebar.shown ? sideWidth : 0;
  useEffect(() => {
    edges.set({ inspectorLeft, sidebarRight });
  }, [edges, inspectorLeft, sidebarRight]);
  const sidebarOffset = useSidebarOffset({
    hidden: !sidebar.shown,
    overlay: sidebar.overlay,
    widensCalendar: !(sidebar.overlay || inspectorOpen),
    width: sideWidth,
    window,
  });
  const cardWidth = Math.min(
    CARD_MAX_WIDTH,
    window.width - inspectorWidth - 64
  );
  const cardHeight = Math.min(CARD_MAX_HEIGHT, window.height - 96);
  const noticeWidth = Math.min(NOTICE_MAX_WIDTH, shownWidth);
  useWorkspaceShortcuts(sidebar, {
    close: closeCard,
    isOpen: focused === "(settings)",
  });
  // Kept while its fields are, so a column isn't drawn again for nothing.
  const panes = useMemo(() => {
    const pane = (role: WorkspaceRole): WorkspacePane => ({
      buttonsSettled,
      closeCard,
      role,
      sidebarOver: sidebar.overlay,
      sidebarShown: sidebar.shown,
      toggleSidebar: sidebar.toggle,
    });
    return { card: pane("card"), main: pane("main"), sidebar: pane("sidebar") };
  }, [
    buttonsSettled,
    closeCard,
    sidebar.overlay,
    sidebar.shown,
    sidebar.toggle,
  ]);

  return (
    <NoticeHost
      style={{
        left: besideWidth + (shownWidth - noticeWidth) / 2,
        width: noticeWidth,
      }}
    >
      {/* The sidebar comes after the calendar, so it is drawn over it
          where it overlays it. */}
      <View className="bg-background flex-1">
        {calendarKey ? (
          <WorkspaceEdgesContext value={edges}>
            <Pane
              height={window.height}
              left={besideWidth}
              pane={panes.main}
              width={calendarWidth}
            >
              {scenes.get(calendarKey)}
            </Pane>
          </WorkspaceEdgesContext>
        ) : null}
        {sidebar.overlay && sidebar.shown ? (
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={StyleSheet.absoluteFill}
          >
            <Pressable
              accessibilityLabel="Hide sidebar"
              className="flex-1 bg-black/20 dark:bg-black/50"
              onPress={sidebar.toggle}
            />
          </Animated.View>
        ) : null}
        {/* Hidden, it is moved off screen, not undrawn: a header laid out
            with no room folds its buttons into its menu for good. A task
            carried out of it keeps it touchable, or the drag would end.
            Over the calendar in dark mode it is raised to the cards' grey. */}
        <Animated.View
          accessibilityElementsHidden={!sidebar.shown}
          className={
            sidebar.overlay && isDarkColorScheme
              ? "border-border bg-card"
              : "border-border bg-sidebar"
          }
          pointerEvents={sidebar.shown || sidebar.dragging ? "auto" : "none"}
          style={[
            {
              borderRightWidth: StyleSheet.hairlineWidth,
              bottom: 0,
              left: 0,
              position: "absolute",
              top: 0,
              width: sideWidth,
            },
            sidebar.overlay &&
              lifted(isDarkColorScheme, "12px 0 40px rgba(0,0,0,0.25)"),
            sidebarOffset,
          ]}
        >
          {tasksKey ? (
            <View className="flex-row">
              <ListRail />
              <Pane
                height={window.height - FOOTER_HEIGHT}
                pane={panes.sidebar}
                width={sideWidth - RAIL_WIDTH}
              >
                {listDrawn ? scenes.get(tasksKey) : null}
              </Pane>
            </View>
          ) : null}
          <SidebarFooter onPress={() => actions.navigate("(settings)")} />
          <SidebarDropArea />
        </Animated.View>
        {settingsKey && settingsDrawn ? (
          <SettingsCard
            height={cardHeight}
            onClose={closeCard}
            open={focused === "(settings)"}
            right={inspectorWidth}
            width={cardWidth}
          >
            <Pane height={cardHeight} pane={panes.card} width={cardWidth}>
              {scenes.get(settingsKey)}
            </Pane>
          </SettingsCard>
        ) : null}
        <CalendarsPopover />
      </View>
    </NoticeHost>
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
