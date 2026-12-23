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
import { StyleSheet, useWindowDimensions } from "react-native";
import Animated, { Keyframe } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_IN_OUT, EASE_IN_OUT_CSS } from "@/lib/easing";
import {
  calendarBarHeightAtom,
  InspectorFirstPageContext,
  InspectorOpenContext,
  PageLeavingContext,
  PaneSizeContext,
  SLIDE_MS,
} from "@/lib/layout";
import { CommandBar } from "./command-bar";
import { replaceInspected, splitRoutes } from "./inspected";
import { Shortcuts, useShortcuts } from "./shortcuts";
import {
  isNarrowWindow,
  lifted,
  shiftFrom,
  sidebarWidth,
  useLayoutAfterSlide,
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
  const { right: edge } = useSafeAreaInsets();
  const pageWidth = sidebarWidth(window.width - edge);
  const width = pageWidth + edge;
  const over = isNarrowWindow(window.width);
  const top = over ? barHeight : 0;
  // A page opening is built off screen, with its shadow when it lies over
  // the calendar, and slides in with the calendar making room once it is
  // laid out. Built in the same drawing, its ~250 ms came between the
  // calendar's move and the slides: the calendar showed a sidebar's width
  // too far right, then jumped.
  const offScreen = over ? width + SHADOW_PT : width;
  const slideIn = useMemo(() => shiftFrom(offScreen), [offScreen]);
  const [isLaidOut, setIsLaidOut] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  if (!page && isLaidOut) {
    setIsLaidOut(false);
    setIsLeaving(true);
  }
  const { foot, onSlideEnd } = useLayoutAfterSlide();
  useShortcuts(page ? { close: () => actions.back() } : {});
  return (
    <>
      <InspectorOpenContext value={isLaidOut}>
        <PageLeavingContext value={isLeaving}>
          <NativeStack {...props} state={base} />
        </PageLeavingContext>
      </InspectorOpenContext>
      {page ? (
        <Animated.View
          className="border-border bg-background"
          // Closed before it slid in, it was never seen.
          exiting={
            isLaidOut
              ? new Keyframe({
                  0: { transform: [{ translateX: 0 }] },
                  100: {
                    easing: EASE_IN_OUT,
                    transform: [{ translateX: width }],
                  },
                })
                  .duration(SLIDE_MS)
                  .withCallback(() => {
                    "worklet";
                    scheduleOnRN(setIsLeaving, false);
                  })
              : undefined
          }
          onCSSAnimationEnd={onSlideEnd}
          onLayout={isLaidOut ? undefined : () => setIsLaidOut(true)}
          style={[
            {
              animationDuration: SLIDE_MS,
              animationFillMode: "both",
              animationName: isLaidOut ? slideIn : undefined,
              animationTimingFunction: EASE_IN_OUT_CSS,
              borderLeftWidth: StyleSheet.hairlineWidth,
              bottom: -foot,
              position: "absolute",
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
            <PaneSizeContext
              value={{ height: window.height - top, width: pageWidth }}
            >
              <NativeStack {...props} state={inspected} />
            </PaneSizeContext>
          </InspectorFirstPageContext>
        </Animated.View>
      ) : null}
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
 * at its right, beside the calendar, narrowing it, or over it in a narrow
 * window, so the calendar stays in view. Takes the same props as `Stack`.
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
