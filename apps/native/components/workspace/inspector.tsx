import type { NavigatorContentProps } from "expo-router";
import {
  createNativeStackProps,
  createStandardRouterNavigator,
  extendRouter,
  IsWithinNativeNavigator,
  isActionHandled,
} from "expo-router";
// Expo Router's own native stack, drawn twice: once for the workspace, once
// for the inspector.
import type {
  NativeStackNavigatorCreateProps,
  StandardNativeStackEventMap,
} from "expo-router/build/fork/native-stack/createNativeStackNavigator";
import { createStandardNativeStackNavigator } from "expo-router/build/fork/native-stack/createNativeStackNavigator";
import { StackRouter } from "expo-router/build/layouts/stack-router";
import { mapProtectedScreen } from "expo-router/build/layouts/stack-utils/mapProtectedScreen";
import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";
import { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { Keyframe } from "react-native-reanimated";
import { OpenItemContext } from "@/components/open-mark";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_IN_OUT, EASE_IN_OUT_CSS } from "@/lib/easing";
import {
  calendarBarHeightAtom,
  InspectorFirstPageContext,
  InspectorOpenContext,
  InspectorOverContext,
  PaneSizeContext,
  SLIDE_MS,
} from "@/lib/layout";
import { CommandBar } from "./command-bar";
import { replaceInspected, splitRoutes } from "./inspected";
import { Shortcuts, useShortcuts } from "./shortcuts";
import {
  afterDrawn,
  lifted,
  MakeWayContext,
  SidebarContext,
  shiftFrom,
  sidebarWidth,
  useSidebar,
} from "./workspace";

const InspectorRouter = extendRouter(StackRouter, ({ baseRouter }) => ({
  getStateForAction(state, action, config) {
    const result = baseRouter.getStateForAction(state, action, config);
    if (!isActionHandled(result)) {
      return result;
    }
    const replaced = replaceInspected(state, result.state);
    return replaced
      ? { ...result, state: { ...result.state, ...replaced } }
      : result;
  },
}));

const NativeStack = createStandardNativeStackNavigator.NavigatorContent;

/** How far the column's shadow reaches past its left edge. */
const SHADOW_PT = 30;

function InspectorContent(
  props: NavigatorContentProps<
    NativeStackNavigationOptions,
    StandardNativeStackEventMap,
    object,
    NativeStackNavigatorCreateProps
  >
) {
  const { actions, state } = props;
  const window = useWindowDimensions();
  const barHeight = useAtomValue(calendarBarHeightAtom);
  const { isDarkColorScheme } = useColorScheme();
  const { base, inspected } = splitRoutes(state);
  const page = inspected.routes[0];
  // The page on top: a tag's page opens its tasks, which open a task.
  const { id: openItem = null } = (inspected.routes[inspected.index]?.params ??
    {}) as { id?: string };
  const width = sidebarWidth(window.width);
  // The slide is the one it came in with: a new one, made as the window is
  // resized, would play again. A page already open as the window becomes
  // this wide is in its place from the start.
  const [slideIn, setSlideIn] = useState(page ? shiftFrom(0) : null);
  if (!page && slideIn) {
    setSlideIn(null);
  }
  const isOpen = slideIn !== null;
  const [drawnKey, setDrawnKey] = useState(page?.key);
  const sidebar = useSidebar({
    inspectorOpen: isOpen,
    // A page in another's place moves the list once it is drawn too: built
    // as the list slid away, it stopped the slide halfway.
    pageKey: page && isOpen ? drawnKey : page?.key,
    windowWidth: window.width,
  });
  const over = sidebar.pageOver;
  const top = over ? barHeight : 0;
  // A page opening is built off screen, with its shadow when it lies over
  // the calendar, and slides in with the calendar making room once it is
  // drawn. Built in the same drawing, its ~250 ms came between the
  // calendar's move and the slides: the calendar showed a sidebar's width
  // too far right, then jumped.
  const offScreen = over ? width + SHADOW_PT : width;
  useShortcuts(page ? { close: () => actions.back() } : {});
  return (
    <>
      {/* Before the calendar here, though drawn over it: slides start in this
          order. After it, the page started about 90 ms behind the calendar,
          which left the window empty between them. The command bar needs the
          same `zIndex` to stay over the page. */}
      {page ? (
        <Animated.View
          className="border-border bg-background"
          // Closed before it slid in, it was never seen.
          exiting={
            slideIn
              ? new Keyframe({
                  0: { transform: [{ translateX: 0 }] },
                  100: {
                    easing: EASE_IN_OUT,
                    transform: [{ translateX: offScreen }],
                  },
                }).duration(SLIDE_MS)
              : undefined
          }
          style={[
            {
              animationDuration: SLIDE_MS,
              animationFillMode: "both",
              animationName: slideIn ?? undefined,
              animationTimingFunction: EASE_IN_OUT_CSS,
              // As the list goes and the calendar slides over to its place.
              transitionDuration: SLIDE_MS,
              transitionProperty: "top",
              transitionTimingFunction: EASE_IN_OUT_CSS,
              borderLeftWidth: StyleSheet.hairlineWidth,
              bottom: 0,
              position: "absolute",
              zIndex: 1,
              right: 0,
              top,
              // Where the slide starts, held after it ends (`both`), as
              // for the sidebar.
              transform: [{ translateX: offScreen }],
              width,
            },
            over && lifted(isDarkColorScheme, "-6px 0 24px rgba(0,0,0,0.14)"),
          ]}
        >
          {/* Another page put in this one's place is drawn afresh, not
              pushed: pushed, its first frames showed the calendar. */}
          <InspectorFirstPageContext key={page.key} value={page.key}>
            <PaneSizeContext value={{ height: window.height - top, width }}>
              <View
                className="flex-1"
                onLayout={() =>
                  afterDrawn(() => {
                    setDrawnKey(page.key);
                    setSlideIn((shown) => shown ?? shiftFrom(offScreen));
                  })
                }
              >
                <NativeStack {...props} state={inspected} />
              </View>
            </PaneSizeContext>
          </InspectorFirstPageContext>
        </Animated.View>
      ) : null}
      <SidebarContext value={sidebar}>
        <InspectorOpenContext value={isOpen}>
          <InspectorOverContext value={isOpen && over ? width : 0}>
            <OpenItemContext value={openItem}>
              <MakeWayContext value={sidebar.makeWay}>
                <NativeStack {...props} state={base} />
              </MakeWayContext>
            </OpenItemContext>
          </InspectorOverContext>
        </InspectorOpenContext>
      </SidebarContext>
      <CommandBar />
    </>
  );
}

const InspectorNavigator = createStandardRouterNavigator(
  InspectorContent,
  InspectorRouter,
  { activityDefaultThreshold: 2, createProps: createNativeStackProps }
);

/**
 * The root stack for the workspace: a page opens in the inspector, a column
 * at its right, beside the calendar or over it (`useSidebar`), so the
 * calendar stays in view. Takes the same props as `Stack`.
 */
export function InspectorStack({
  children,
  ...props
}: ComponentProps<typeof InspectorNavigator>) {
  const screens = useMemo(
    () => mapProtectedScreen({ children, guard: true }).children,
    [children]
  );
  return (
    <Shortcuts>
      <IsWithinNativeNavigator value>
        <InspectorNavigator {...props}>{screens}</InspectorNavigator>
      </IsWithinNativeNavigator>
    </Shortcuts>
  );
}
