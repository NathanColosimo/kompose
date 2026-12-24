import "../global.css";

import type { StateConfig } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { StateProvider } from "@kompose/state/state-provider";
import { QueryClientProvider } from "@tanstack/react-query";
import { Image } from "expo-image";
import { SplashScreen, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Provider as JotaiProvider } from "jotai";
import React from "react";
import {
  Alert,
  Keyboard,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ridge from "@/assets/images/ridge.webp";
import { pageSlid } from "@/components/composer";
import { SocialAuthButtons } from "@/components/social-auth-buttons";
import { TaskQuestionAlerts } from "@/components/tasks/task-question-alerts";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { InspectorStack } from "@/components/workspace/inspector";
import { useNativeRealtimeSync } from "@/hooks/use-realtime-sync";
import { useWidgetSync } from "@/hooks/use-widget-sync";
import { setAndroidNavigationBar } from "@/lib/android-navigation-bar";
import { authClient } from "@/lib/auth-client";
import { restoreColorScheme, useColorScheme } from "@/lib/color-scheme-context";
import { useIsWorkspace } from "@/lib/layout";
import { usePagePrefetch } from "@/lib/page-prefetch";
import { pagePrefetchRouter } from "@/lib/page-preloads";
import {
  usePageScreenOptions,
  useShortSheetScreenOptions,
} from "@/lib/stack-options";
import { storage } from "@/lib/state-storage";
import { NAV_THEME } from "@/lib/theme";
import { createQueryClient, orpc } from "@/utils/orpc";

/** What React Native gives React to run its work with. Not documented. */
const { nativeRuntimeScheduler: scheduler } = globalThis as {
  nativeRuntimeScheduler?: {
    unstable_ImmediatePriority: number;
    unstable_scheduleCallback: (priority: number, run: () => void) => void;
  };
};

SplashScreen.preventAutoHideAsync();
// A link can open the app with a field to type in.
Keyboard.addListener("keyboardWillShow", SplashScreen.hide);
const appearanceReady = restoreColorScheme();

export const unstable_settings = {
  initialRouteName: "(tabs)",
};

/** A full-screen message and one action, for when no session is loaded. */
function SessionGateScreen({
  children,
  message,
  title,
}: {
  children: React.ReactNode;
  message: string;
  title: string;
}) {
  const { isDarkColorScheme } = useColorScheme();
  const { height, width } = useWindowDimensions();
  return (
    <ScrollView
      className="bg-background flex-1"
      contentContainerStyle={{ flexGrow: 1 }}
      onLayout={SplashScreen.hide}
    >
      <StatusBar style={isDarkColorScheme ? "light" : "dark"} />
      <View className="grow items-center justify-center px-6 pt-20 pb-8">
        <View className="w-full max-w-sm gap-7">
          <View className="items-center gap-2">
            <Text className="font-sans-semibold text-center text-3xl tracking-tight">
              {title}
            </Text>
            <Text className="text-muted-foreground text-center">{message}</Text>
          </View>
          {children}
        </View>
      </View>
      <View
        pointerEvents="none"
        style={{
          height: Math.min(height * 0.28, width * 0.6),
          isolation: "isolate",
        }}
      >
        <Image
          contentPosition={{ left: "82%", top: "40%" }}
          source={ridge}
          style={StyleSheet.absoluteFill}
        />
        {isDarkColorScheme ? null : (
          <View
            className="absolute inset-0 bg-white"
            style={{ mixBlendMode: "difference" }}
          />
        )}
      </View>
    </ScrollView>
  );
}

/** Takes the start screen away in the frame that shows the first tasks. */
function StartScreenEnd() {
  const { isPending } = useTasksQuery();
  React.useLayoutEffect(() => {
    if (!isPending) {
      // Not at once, nor in `useEffect` or `setImmediate`: they run before iOS
      // gets the page. `onLayout` waits for the rest of the start's work, and
      // timers, `requestAnimationFrame` too, came a second late.
      scheduler?.unstable_scheduleCallback(
        scheduler.unstable_ImmediatePriority,
        SplashScreen.hide
      );
    }
  }, [isPending]);
  return null;
}

function RootLayoutContent({
  data: session,
  error: sessionError,
  isPending: isSessionPending,
  refetch: refetchSession,
}: ReturnType<typeof authClient.useSession>) {
  const { colorScheme, isDarkColorScheme } = useColorScheme();
  const sessionUser = session?.user;
  useNativeRealtimeSync(sessionUser?.id);
  usePagePrefetch();
  useWidgetSync();
  // Better Auth clears the error and reports pending while it checks again,
  // so this is what keeps the failed screen up during a retry.
  const [isRetryingSession, startSessionRetry] = React.useTransition();

  React.useEffect(() => {
    setAndroidNavigationBar(colorScheme);
  }, [colorScheme]);

  const theme = isDarkColorScheme ? NAV_THEME.dark : NAV_THEME.light;
  const isWorkspace = useIsWorkspace();
  const RootStack = isWorkspace ? InspectorStack : Stack;
  const pageOptions = usePageScreenOptions();
  const shortSheetOptions = useShortSheetScreenOptions();

  // A session saved on the phone shows the app at once, while the check with
  // the server is still running and after one fails.
  if (sessionUser) {
    // The theme reaches every native header, so iOS draws header glass for
    // the active scheme instead of always for light.
    return (
      <ThemeProvider value={theme}>
        <View
          className="bg-background flex-1"
          // On a slow connection the app shows before its tasks.
          onLayout={() => setTimeout(SplashScreen.hide, 1000)}
        >
          {/* iOS asks the root stack's top page for the status bar's style
            (not a tab's own stack, and not `StatusBar`), and left unset it
            follows iOS's appearance, not the app's. */}
          <RootStack
            screenListeners={{ transitionEnd: pageSlid }}
            screenOptions={{
              statusBarStyle: isDarkColorScheme ? "light" : "dark",
            }}
            UNSTABLE_router={pagePrefetchRouter}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="task/new" options={pageOptions} />
            <Stack.Screen name="task/[id]" options={pageOptions} />
            <Stack.Screen name="tag/new" options={pageOptions} />
            <Stack.Screen name="tag/[id]" options={pageOptions} />
            <Stack.Screen name="tag/[id]/tasks" options={pageOptions} />
            <Stack.Screen name="event" options={pageOptions} />
            <Stack.Screen
              name="schedule-task"
              options={{ ...pageOptions, headerTitle: "Schedule a task" }}
            />
            {/* A page in the inspector, which has no sheets. */}
            <Stack.Screen
              name="workout/[id]"
              options={isWorkspace ? pageOptions : shortSheetOptions}
            />
          </RootStack>
          <TaskQuestionAlerts />
          <StartScreenEnd />
        </View>
      </ThemeProvider>
    );
  }

  // A failed check doesn't say the user is signed out, so it offers a retry
  // instead of the sign-in screen.
  if (sessionError || isRetryingSession) {
    return (
      <SessionGateScreen
        message="Kompose couldn't be reached. Check your connection and try again."
        title="Couldn't check your sign-in"
      >
        <Button
          loading={isRetryingSession}
          onPress={() => startSessionRetry(() => refetchSession())}
        >
          Try again
        </Button>
      </SessionGateScreen>
    );
  }

  if (isSessionPending) {
    return null;
  }

  return (
    <SessionGateScreen
      message="Your calendar and tasks in one place."
      title="Sign in to Kompose"
    >
      <SocialAuthButtons />
    </SessionGateScreen>
  );
}

const stateConfig: StateConfig = {
  notifyError: (error: Error) => {
    Alert.alert(errorMessage(error));
  },
  orpc,
};

function SessionProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <JotaiProvider>
        <StateProvider config={stateConfig} storage={storage}>
          {children}
        </StateProvider>
      </JotaiProvider>
    </QueryClientProvider>
  );
}

export default function RootLayout() {
  React.use(appearanceReady);
  const session = authClient.useSession();

  return (
    <GestureHandlerRootView className="flex-1">
      <SessionProviders key={session.data?.user.id}>
        <RootLayoutContent {...session} />
      </SessionProviders>
    </GestureHandlerRootView>
  );
}
