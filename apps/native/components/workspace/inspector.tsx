import type { NavigatorContentProps } from "expo-router";
import {
  createNativeStackProps,
  createStandardRouterNavigator,
  extendRouter,
  IsWithinNativeNavigator,
  isActionHandled,
  useRootNavigationState,
} from "expo-router";
// Expo Router's own native stack, drawn twice: once for the workspace and
// what opens over it, once for the inspector.
import type {
  NativeStackNavigatorCreateProps,
  StandardNativeStackEventMap,
} from "expo-router/build/fork/native-stack/createNativeStackNavigator";
import { createStandardNativeStackNavigator } from "expo-router/build/fork/native-stack/createNativeStackNavigator";
import { StackRouter } from "expo-router/build/layouts/stack-router";
import { mapProtectedScreen } from "expo-router/build/layouts/stack-utils/mapProtectedScreen";
import { useAtomValue, useStore } from "jotai";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import type { CSSAnimationKeyframes } from "react-native-reanimated";
import Animated, { Easing, Keyframe } from "react-native-reanimated";
import { onTasksTabAtom } from "@/components/tasks/picked-list";
import { useColorScheme } from "@/lib/color-scheme-context";
import {
  calendarBarHeightAtom,
  InInspectorContext,
  InspectorMotionContext,
  InspectorWidthContext,
  inspectorOverWidthAtom,
  inspectorPlaceAtom,
  PaneSizeProvider,
} from "@/lib/layout";
import { BarPopoverHost } from "./bar-popover";
import { CommandPaletteHost } from "./command-palette";
import { Shortcuts } from "./shortcuts";
import {
  afterDrawn,
  EASE_OUT,
  SLIDE_MS,
  shiftFrom,
  sidebarWidth,
} from "./workspace";

/**
 * Closing an inspector that narrowed the calendar (`inspectorPlaceAtom`),
 * how long it waits before sliding away, while the calendar is laid out
 * wider under it. Slid away at once, the first 100 ms of the slide went to
 * that layout and it was gone in one frame.
 */
const CLOSE_WAIT_MS = 120;
/**
 * The column's edge where it is drawn over the calendar: a shadow, or in
 * dark mode, where a shadow barely shows, a light ring, as the sidebar has
 * over the calendar (`sidebarStyle`).
 */
const OVER_EDGE = {
  dark: "0 0 0 1px rgba(255,255,255,0.1)",
  light: "-6px 0 24px rgba(0, 0, 0, 0.14)",
};

/**
 * The inspector's column. Opened, it waits off the window's right until it
 * is drawn, then slides in with the calendar and the sidebar (see
 * `InspectorContent`), or is there at once when `still`. Closed, it slides
 * out, after `CLOSE_WAIT_MS` where it had narrowed the calendar. Drawn over
 * the calendar, it starts under the calendar's bar, as iPad's Pages opens
 * its panels under the toolbar, and its edge is marked as the sidebar's is
 * over the calendar.
 */
function InspectorColumn({
  children,
  onLayout,
  slideIn,
  still,
  width,
}: {
  children: ReactNode;
  onLayout: () => void;
  slideIn: CSSAnimationKeyframes | undefined;
  still: boolean;
  width: number;
}) {
  const place = useAtomValue(inspectorPlaceAtom);
  const barHeight = useAtomValue(calendarBarHeightAtom);
  const { isDarkColorScheme } = useColorScheme();
  return (
    <Animated.View
      exiting={new Keyframe({
        0: { transform: [{ translateX: 0 }] },
        100: {
          easing: Easing.bezier(0.32, 0.72, 0, 1),
          transform: [{ translateX: width }],
        },
      })
        .duration(SLIDE_MS)
        .delay(place === "narrows" ? CLOSE_WAIT_MS : 0)}
      onLayout={onLayout}
      style={{
        animationDuration: SLIDE_MS,
        // Off the window's right, with the slide's end held after it (see
        // `useSidebarOffset`).
        animationFillMode: "both",
        animationName: slideIn,
        animationTimingFunction: EASE_OUT,
        boxShadow:
          place === "over"
            ? OVER_EDGE[isDarkColorScheme ? "dark" : "light"]
            : undefined,
        // Over the calendar, under its bar: the title and its buttons stay
        // in view and in reach.
        marginTop: place === "over" ? barHeight : 0,
        transform: [{ translateX: still ? 0 : width }],
        width,
      }}
    >
      {children}
    </Animated.View>
  );
}

/** The pages drawn in the inspector, beside the workspace, not over it. */
const INSPECTED = new Set(["event", "task/[id]", "task/new", "workout/[id]"]);

/** Where the inspector's pages start in `routes`; -1 with none open. */
function firstInspected(routes: readonly { name: string }[]) {
  return routes.findIndex((route) => INSPECTED.has(route.name));
}

/**
 * The root stack's router, with one change: a page opened while another is
 * in the inspector takes its place, with whatever was opened over it, as
 * picking another event in a calendar app shows that one instead. The page
 * left can still stop it, as one with unsaved changes does.
 */
const InspectorRouter = extendRouter(StackRouter, ({ baseRouter }) => ({
  getStateForAction(state, action, config) {
    const result = baseRouter.getStateForAction(state, action, config);
    if (!isActionHandled(result)) {
      return result;
    }
    const { routes } = result.state;
    const top = routes.at(-1);
    const first = firstInspected(routes);
    if (
      !top ||
      routes.length <= state.routes.length ||
      !INSPECTED.has(top.name) ||
      first === routes.length - 1
    ) {
      return result;
    }
    const kept = [...routes.slice(0, first), top];
    return {
      ...result,
      state: { ...result.state, index: kept.length - 1, routes: kept },
    };
  },
}));

const NativeStack = createStandardNativeStackNavigator.NavigatorContent;

type NativeStackProps = ComponentProps<typeof NativeStack>;

function InspectorContent(props: NativeStackProps) {
  const { state } = props;
  const window = useWindowDimensions();
  const first = firstInspected(state.routes);
  const base = first === -1 ? state.routes : state.routes.slice(0, first);
  const inspected = first === -1 ? [] : state.routes.slice(first);
  // About a phone's width, so a page reads as it does there, and the
  // sidebar's: where the inspector takes the sidebar's place the calendar
  // keeps its width, so it isn't laid out again and the inspector is drawn
  // at once (8 pt wider, it came 110 to 145 ms later). Drawn over the
  // calendar, it reaches the line between two days.
  const width =
    useAtomValue(inspectorOverWidthAtom) ?? sidebarWidth(window.width);
  const stackOf = (routes: typeof state.routes) => ({
    ...state,
    index: routes.length - 1,
    routes,
  });
  const page = inspected[0];
  // In two steps once the column and its page are laid out (100 to 170 ms):
  // `placed`, everything goes to its new place but is held where it was,
  // then, once that is drawn, `slideIn`, the column, the calendar and the
  // sidebar slide from the same drawing. A slide started before a drawing
  // that moved things ran ahead of it, on the old places, and the three
  // drifted a frame or two apart. Waiting for the column to be drawn before
  // `placed` as well only put off the slide. Where the calendar is narrowed
  // for it (on its side, the sidebar hidden), `placed` lays it out narrower
  // and the column slides into the room it leaves: laid out once the column
  // had slid over it, its days jumped from seven to six after the slide.
  // Where it is drawn over the calendar (`inspectorPlaceAtom`), only the
  // column moves. A page already open as the inspector is drawn (the
  // window just crossed into the workspace's width) is placed `still`, as
  // the resize already moved everything.
  const [placed, setPlaced] = useState(false);
  const [still, setStill] = useState(page !== undefined);
  const [slideIn, setSlideIn] = useState<CSSAnimationKeyframes>();
  if (!page && (placed || slideIn || still)) {
    setPlaced(false);
    setStill(false);
    setSlideIn(undefined);
  }
  useEffect(() => {
    if (!placed || still) {
      return;
    }
    afterDrawn(() => setSlideIn(shiftFrom(width)));
  }, [placed, still, width]);
  // Until it has slid in, the workspace keeps the window's width under it,
  // so the calendar sliding over isn't cut off at the column's edge; and
  // for good where the column is drawn over the calendar.
  const over = useAtomValue(inspectorPlaceAtom) === "over";
  const [slid, setSlid] = useState(false);
  useEffect(() => {
    setSlid(false);
    if (slideIn) {
      const timer = setTimeout(() => setSlid(true), SLIDE_MS);
      return () => clearTimeout(timer);
    }
  }, [slideIn]);
  let motion: "held" | "sliding" | "slid" | "still" = "sliding";
  if (still) {
    motion = "still";
  } else if (placed && !slideIn) {
    motion = "held";
  } else if (page && slid) {
    motion = "slid";
  }
  return (
    <Shortcuts>
      <InspectorWidthContext value={page && placed ? width : 0}>
        <InspectorMotionContext value={motion}>
          <View className="bg-background flex-1 flex-row">
            <View
              className="flex-1"
              style={{
                marginRight: page && (over || !(slid || still)) ? -width : 0,
              }}
            >
              <NativeStack {...props} state={stackOf(base)} />
            </View>
            {page ? (
              <InspectorColumn
                onLayout={() => {
                  if (!placed) {
                    setPlaced(true);
                  }
                }}
                slideIn={slideIn}
                still={still}
                width={width}
              >
                {/* A page put in another's place draws fresh, not pushed, at
                  once: faded in, its first frames showed the calendar under
                  it. */}
                <View
                  className="border-border bg-background flex-1"
                  key={page.key}
                  style={{ borderLeftWidth: StyleSheet.hairlineWidth }}
                >
                  <InInspectorContext value>
                    <PaneSizeProvider value={{ height: window.height, width }}>
                      <NativeStack {...props} state={stackOf(inspected)} />
                    </PaneSizeProvider>
                  </InInspectorContext>
                </View>
              </InspectorColumn>
            ) : null}
            <BarPopoverHost />
            <CommandPaletteHost />
          </View>
        </InspectorMotionContext>
      </InspectorWidthContext>
    </Shortcuts>
  );
}

const InspectorNavigator = createStandardRouterNavigator(
  InspectorContent as unknown as (
    props: NavigatorContentProps<
      object,
      StandardNativeStackEventMap,
      object,
      NativeStackNavigatorCreateProps
    >
  ) => ReactNode,
  InspectorRouter,
  { activityDefaultThreshold: 2, createProps: createNativeStackProps }
);

/**
 * The root stack for a wide window: the workspace, with a task's, an
 * event's or a workout's page in a column at its right, the inspector, so
 * the calendar stays in view and in reach while it is open. Takes the same
 * `Stack.Screen`s as `Stack`.
 */
export function InspectorStack({ children }: { children: ReactNode }) {
  const screens = useMemo(
    () => mapProtectedScreen({ children, guard: true }).children,
    [children]
  );
  return (
    <IsWithinNativeNavigator value>
      <InspectorNavigator>{screens}</InspectorNavigator>
    </IsWithinNativeNavigator>
  );
}

type RootRoutes = ReturnType<typeof useRootNavigationState>["routes"];

/** The route named `name` in the navigation state, at any depth. */
function findRoute(
  routes: RootRoutes | undefined,
  name: string
): RootRoutes[number] | undefined {
  for (const route of routes ?? []) {
    const found =
      route.name === name
        ? route
        : findRoute(route.state?.routes as RootRoutes | undefined, name);
    if (found) {
      return found;
    }
  }
}

/** Whether the tabs show Tasks, the first tab, unless another was picked. */
function onTasksTab(routes: RootRoutes | undefined) {
  const tabs = findRoute(routes, "(tabs)")?.state;
  return (tabs?.routes[tabs.index ?? 0]?.name ?? "(tasks)") === "(tasks)";
}

/**
 * Notes, in the phone layout, whether the Tasks tab is the one open
 * (`onTasksTabAtom`): a window widened from it shows the workspace's
 * sidebar. A component of its own, so the root's navigation state changing
 * draws only it, not the root stack.
 */
export function RememberTasksTab({ isWorkspace }: { isWorkspace: boolean }) {
  const routes = useRootNavigationState()?.routes;
  const store = useStore();
  useEffect(() => {
    if (!isWorkspace) {
      store.set(onTasksTabAtom, onTasksTab(routes));
    }
  });
  return null;
}
