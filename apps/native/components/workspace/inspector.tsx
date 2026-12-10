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
import { useMemo } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Animated, { Keyframe } from "react-native-reanimated";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_IN_OUT, EASE_IN_OUT_CSS } from "@/lib/easing";
import {
  calendarBarHeightAtom,
  InspectorFirstPageContext,
  InspectorOpenContext,
  PaneSizeContext,
  SLIDE_MS,
} from "@/lib/layout";
import { CommandBar } from "./command-bar";
import { replaceInspected, splitRoutes } from "./inspected";
import { Shortcuts, useShortcuts } from "./shortcuts";
import { isNarrowWindow, lifted, shiftFrom, sidebarWidth } from "./workspace";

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
  const width = sidebarWidth(window.width);
  const over = isNarrowWindow(window.width);
  const top = over ? barHeight : 0;
  const slideIn = useMemo(() => shiftFrom(width), [width]);
  useShortcuts(page ? { close: () => actions.back() } : {});
  return (
    <>
      <InspectorOpenContext value={page !== undefined}>
        <NativeStack {...props} state={base} />
      </InspectorOpenContext>
      {page ? (
        <Animated.View
          className="border-border bg-background"
          exiting={new Keyframe({
            0: { transform: [{ translateX: 0 }] },
            100: { easing: EASE_IN_OUT, transform: [{ translateX: width }] },
          }).duration(SLIDE_MS)}
          style={[
            {
              animationDuration: SLIDE_MS,
              animationFillMode: "both",
              animationName: slideIn,
              animationTimingFunction: EASE_IN_OUT_CSS,
              borderLeftWidth: StyleSheet.hairlineWidth,
              bottom: 0,
              position: "absolute",
              right: 0,
              top,
              width,
            },
            over && lifted(isDarkColorScheme, "-6px 0 24px rgba(0,0,0,0.14)"),
          ]}
        >
          {/* Another page put in this one's place is drawn afresh, not
              pushed: pushed, its first frames showed the calendar. */}
          <InspectorFirstPageContext key={page.key} value={page.key}>
            <PaneSizeContext value={{ height: window.height - top, width }}>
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
