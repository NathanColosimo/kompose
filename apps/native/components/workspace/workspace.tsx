import type { NavigatorContentProps } from "expo-router";
import { createStandardRouterNavigator, TabRouter } from "expo-router";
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
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useSharedValue,
} from "react-native-reanimated";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { LIFTED_RIM_DARK } from "@/components/calendar/calendar-blocks";
import {
  blockDraggingAtom,
  SidebarRightContext,
} from "@/components/calendar/drag-session";
import { carriedOverTrayAtom } from "@/components/calendar/task-tray";
import { Avatar } from "@/components/settings/settings-list";
import { pickedListAtom, taskSearchAtom } from "@/components/tasks/picked-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { NoticeHost } from "@/components/ui/undo-notice";
import { authClient } from "@/lib/auth-client";
import { useColorScheme } from "@/lib/color-scheme-context";
import type { WorkspaceRole } from "@/lib/layout";
import {
  HOVER,
  InspectorOpenContext,
  PaneSizeContext,
  SLIDE_MS,
  WORKSPACE_MIN_WIDTH,
  WorkspaceRoleContext,
} from "@/lib/layout";
import { SlideView } from "@/modules/slide-view";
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
export function isNarrowWindow(windowWidth: number) {
  return windowWidth - sidebarWidth(windowWidth) < MIN_CALENDAR_BESIDE_SIDEBAR;
}

/**
 * How long a column takes to a new `place`: it slides there, and is there at
 * once when its `size` changes too, as iOS moves everything while a window is
 * resized.
 */
function useSlideMs(place: number, size: string) {
  const [last, setLast] = useState({ place, size, slideMs: 0 });
  if (last.place === place && last.size === size) {
    return last.slideMs;
  }
  const slideMs = last.size === size ? SLIDE_MS : 0;
  setLast({ place, size, slideMs });
  return slideMs;
}

interface WorkspacePane {
  /** False until the window has settled; see `useButtonsSettled`. */
  buttonsSettled: boolean;
  /** Leaves the settings card for the calendar. */
  closeCard: () => void;
  role: WorkspaceRole;
  /**
   * The sidebar is drawn over the calendar (a narrow window), or was when it
   * was last shown: its bar doesn't change while it slides away.
   */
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
  children,
  height,
  left,
  pane,
  right = 0,
  width,
}: {
  children: ReactNode;
  height: number;
  /** Where it is in the workspace; in the flow of its parent without. */
  left?: number;
  pane: WorkspacePane;
  /** How much further it runs on under a bar down the window's right edge. */
  right?: number;
  width: number;
}) {
  const insets = useSafeAreaInsets();
  const size = useMemo(() => ({ height, width }), [height, width]);
  const slideMs = useSlideMs(left ?? 0, String(width));
  // Buttons set in a bar that already had its size still folded into one
  // "•••" now and then, and stayed so until the bar's width changed. So a pane
  // is a hairline narrower until its buttons are drawn. Not on a Duo: a bar that
  // ends short of the window's edge has its buttons in the bar, and they then
  // jump to the strip at that edge.
  const [buttonsDrawn, setButtonsDrawn] = useState(
    pane.buttonsSettled || !(Platform.OS === "ios" && Platform.isPad)
  );
  useEffect(() => {
    if (pane.buttonsSettled) {
      afterDrawn(() => setButtonsDrawn(true));
    }
  }, [pane.buttonsSettled]);
  return (
    <WorkspacePaneContext value={pane}>
      <WorkspaceRoleContext value={pane.role}>
        <PaneSizeContext value={size}>
          <SafeAreaInsetsContext value={{ ...insets, right }}>
            <SlideView
              slideMs={slideMs}
              style={[
                {
                  height,
                  width:
                    width +
                    right -
                    (buttonsDrawn ? 0 : StyleSheet.hairlineWidth),
                },
                left !== undefined && {
                  position: "absolute",
                  transform: [{ translateX: left }],
                },
              ]}
            >
              {children}
            </SlideView>
          </SafeAreaInsetsContext>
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
function afterDrawn(fn: () => void) {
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

/** Off screen, so a hidden sidebar isn't undrawn; over the calendar with its shadow. */
function hiddenSidebarLeft(width: number, overlay: boolean) {
  return overlay ? -width - 60 : -width;
}

/**
 * Whether the sidebar is shown, and where. Beside the calendar and over it
 * (`overlay`) each keep their own choice, so a window resized across the
 * line finds the sidebar as it was left there. A task carried to the
 * calendar's left edge brings a hidden sidebar out (`revealed`).
 */
function useSidebar(windowWidth: number, inspectorOpen: boolean) {
  const givesWay =
    inspectorOpen &&
    windowWidth - 2 * sidebarWidth(windowWidth) < MIN_CALENDAR_BESIDE_SIDEBAR;
  const isOver = isNarrowWindow(windowWidth) || givesWay;
  const [shownBeside, setShownBeside] = useState(true);
  const [shownOver, setShownOver] = useState(false);
  const [wasOpen, setWasOpen] = useState(inspectorOpen);
  if (wasOpen !== inspectorOpen) {
    setWasOpen(inspectorOpen);
    if (inspectorOpen) {
      setShownOver(false);
    }
  }
  const dragging = useAtomValue(blockDraggingAtom);
  // Not on the hold: a row let go where it was stays in view.
  const isCarriedOut = !useAtomValue(carriedOverTrayAtom);
  if (isCarriedOut && isOver && shownOver) {
    setShownOver(false);
  }
  const isTaskOver = useAtomValue(sidebarDropAtom) === "over";
  const chosen = isOver ? shownOver : shownBeside;
  const revealed = !chosen && isTaskOver;
  const overlay = isOver || revealed;
  const shown = chosen || revealed;
  const [lastShownOver, setLastShownOver] = useState(overlay);
  if (shown && lastShownOver !== overlay) {
    setLastShownOver(overlay);
  }
  const toggle = useCallback(
    () => (isOver ? setShownOver : setShownBeside)((was) => !was),
    [isOver]
  );
  return {
    dragging,
    lastShownOver,
    overlay,
    shown,
    toggle,
  };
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
  // What a Duo's bar down the right edge covers.
  const { right: edge } = useSafeAreaInsets();
  const sideWidth = sidebarWidth(window.width - edge);
  const inspectorOpen = use(InspectorOpenContext);
  const sidebar = useSidebar(window.width, inspectorOpen);
  const buttonsSettled = useButtonsSettled(window.width, listDrawn);
  const besideWidth = sidebar.shown && !sidebar.overlay ? sideWidth : 0;
  const inspectorWidth = inspectorOpen ? sideWidth + edge : 0;
  const coveredRight = Math.max(inspectorWidth, edge);
  // What the inspector leaves of the calendar; in a narrow window it is
  // drawn over the calendar, which keeps the window's width.
  const shownWidth = window.width - besideWidth - coveredRight;
  const inspectorBeside = isNarrowWindow(window.width) ? 0 : inspectorWidth;
  const calendarEdge = Math.max(edge - inspectorBeside, 0);
  const sidebarRight = useSharedValue(0);
  useEffect(() => {
    sidebarRight.set(sidebar.shown ? sideWidth : 0);
  }, [sideWidth, sidebar.shown, sidebarRight]);
  const sidebarLeft = sidebar.shown
    ? 0
    : hiddenSidebarLeft(sideWidth, sidebar.overlay);
  const sidebarSlideMs = useSlideMs(
    sidebarLeft,
    `${window.width}x${window.height}`
  );
  const cardWidth = Math.min(CARD_MAX_WIDTH, window.width - coveredRight - 64);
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
      sidebarOver: sidebar.lastShownOver,
      sidebarShown: sidebar.shown,
      toggleSidebar: sidebar.toggle,
    });
    return { card: pane("card"), main: pane("main"), sidebar: pane("sidebar") };
  }, [
    buttonsSettled,
    closeCard,
    sidebar.lastShownOver,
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
          <SidebarRightContext value={sidebarRight}>
            <Pane
              height={window.height}
              left={besideWidth}
              pane={panes.main}
              right={calendarEdge}
              width={
                window.width - besideWidth - inspectorBeside - calendarEdge
              }
            >
              {scenes.get(calendarKey)}
            </Pane>
          </SidebarRightContext>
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
        <SlideView
          accessibilityElementsHidden={!sidebar.shown}
          className={
            sidebar.overlay && isDarkColorScheme
              ? "border-border bg-card"
              : "border-border bg-sidebar"
          }
          pointerEvents={sidebar.shown || sidebar.dragging ? "auto" : "none"}
          slideMs={sidebarSlideMs}
          style={[
            {
              borderRightWidth: StyleSheet.hairlineWidth,
              bottom: 0,
              left: 0,
              position: "absolute",
              top: 0,
              transform: [{ translateX: sidebarLeft }],
              width: sideWidth,
            },
            sidebar.overlay &&
              lifted(isDarkColorScheme, "12px 0 40px rgba(0,0,0,0.25)"),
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
        </SlideView>
        {settingsKey && settingsDrawn ? (
          <SettingsCard
            height={cardHeight}
            onClose={closeCard}
            open={focused === "(settings)"}
            right={coveredRight}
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
